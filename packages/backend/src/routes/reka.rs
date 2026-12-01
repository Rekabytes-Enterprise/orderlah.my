use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    routing::{get, post},
};
use openidconnect::{
    AccessTokenHash, AuthorizationCode, CsrfToken, EndpointMaybeSet, EndpointNotSet, EndpointSet,
    Nonce, OAuth2TokenResponse, PkceCodeChallenge, PkceCodeVerifier, Scope, TokenResponse,
    core::{CoreAuthenticationFlow, CoreClient, CoreProviderMetadata, CoreUserInfoClaims},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;
use std::time::Duration;

use crate::{
    AppState, auth,
    config::Reka,
    error::{ApiError, ApiResult},
    now,
};

const FLOW_SECONDS: i64 = 600;

pub(crate) type Client = CoreClient<
    EndpointSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointMaybeSet,
    EndpointMaybeSet,
>;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/auth", get(enabled))
        .route("/auth/start", post(start))
        .route("/auth/callback", post(callback))
}

pub(crate) fn auth_failure() -> ApiError {
    ApiError::invalid("Reka Bytes sign-in failed. Start again and try once more.")
}

async fn enabled(State(state): State<AppState>) -> Json<Value> {
    Json(json!({ "reka": state.config.reka.is_some() }))
}

/// Discovery is pinned to the configured issuer origin, like Rooxcode.
pub(crate) async fn oidc_client(reka: &Reka) -> Result<(Client, reqwest::Client), ApiError> {
    let http = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| auth_failure())?;
    let metadata = CoreProviderMetadata::discover_async(reka.issuer.clone(), &http)
        .await
        .map_err(|_| auth_failure())?;
    let origin = reka.issuer.url().origin();
    if metadata.authorization_endpoint().url().origin() != origin
        || metadata.jwks_uri().url().origin() != origin
        || !metadata
            .token_endpoint()
            .is_some_and(|url| url.url().origin() == origin)
        || !metadata
            .userinfo_endpoint()
            .is_some_and(|url| url.url().origin() == origin)
    {
        return Err(auth_failure());
    }
    let client = CoreClient::from_provider_metadata(
        metadata,
        reka.client_id.clone(),
        Some(reka.client_secret.clone()),
    )
    .set_redirect_uri(reka.redirect.clone());
    Ok((client, http))
}

async fn start(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let reka = state
        .config
        .reka
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?;
    let (client, _http) = oidc_client(reka).await?;
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let (url, csrf, nonce) = client
        .authorize_url(
            CoreAuthenticationFlow::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .set_pkce_challenge(challenge)
        .add_scope(Scope::new("openid".into()))
        .add_scope(Scope::new("email".into()))
        .add_scope(Scope::new("profile".into()))
        .url();
    let mut tx = state.store.tx().await?;
    sqlx::query("DELETE FROM seller_auth_flows WHERE expires_at <= $1")
        .bind(now())
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO seller_auth_flows (state, nonce, verifier, expires_at) VALUES ($1, $2, $3, $4)",
    )
    .bind(csrf.secret())
    .bind(nonce.secret())
    .bind(verifier.secret())
    .bind(now() + FLOW_SECONDS)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(json!({ "url": url.as_str() })))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CallbackInput {
    code: String,
    state: String,
}

pub(crate) struct Identity {
    pub(crate) issuer: String,
    pub(crate) subject: String,
    pub(crate) email: Option<String>,
    pub(crate) name: Option<String>,
}

async fn callback(
    State(state): State<AppState>,
    Json(input): Json<CallbackInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let reka = state
        .config
        .reka
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?;
    if input.code.len() > 4096 || input.state.len() > 256 {
        return Err(auth_failure());
    }
    let flow = sqlx::query(
        "DELETE FROM seller_auth_flows WHERE state = $1 AND expires_at > $2 RETURNING nonce, verifier",
    )
    .bind(&input.state)
    .bind(now())
    .fetch_optional(state.store.pool())
    .await?
    .ok_or_else(auth_failure)?;
    let (client, http) = oidc_client(reka).await?;
    let identity = exchange_profile(
        reka,
        client.clone(),
        &http,
        input.code,
        flow.get("nonce"),
        flow.get("verifier"),
    )
    .await?;

    let mut tx = state.store.tx().await?;
    // Identity wins; then link a matching email account; then register fresh.
    let sid: Option<i64> =
        sqlx::query_scalar("SELECT id FROM sellers WHERE auth_issuer = $1 AND auth_sub = $2")
            .bind(&identity.issuer)
            .bind(&identity.subject)
            .fetch_optional(&mut *tx)
            .await?;
    let sid = match sid {
        Some(sid) => sid,
        None => {
            let linked = match &identity.email {
                Some(email) => {
                    sqlx::query_scalar::<_, i64>(
                        "UPDATE sellers SET auth_issuer = $1, auth_sub = $2
                         WHERE lower(email) = lower($3) AND auth_sub IS NULL
                         RETURNING id",
                    )
                    .bind(&identity.issuer)
                    .bind(&identity.subject)
                    .bind(email)
                    .fetch_optional(&mut *tx)
                    .await?
                }
                None => None,
            };
            match linked {
                Some(sid) => sid,
                None => {
                    let name = identity
                        .name
                        .clone()
                        .or_else(|| {
                            identity
                                .email
                                .clone()
                                .map(|e| e.split('@').next().unwrap_or("Seller").to_owned())
                        })
                        .unwrap_or_else(|| "Seller".into());
                    let inserted = sqlx::query_scalar::<_, i64>(
                        "INSERT INTO sellers (email, name, password_hash, auth_issuer, auth_sub)
                         VALUES ($3, $2, NULL, $1, $4) RETURNING id",
                    )
                    .bind(&identity.issuer)
                    .bind(&name)
                    .bind(identity.email.clone())
                    .bind(&identity.subject)
                    .fetch_optional(&mut *tx)
                    .await;
                    match inserted {
                        Ok(Some(sid)) => sid,
                        // Unique identity index lost a race: adopt the winner.
                        Err(error)
                            if error
                                .as_database_error()
                                .is_some_and(|e| e.code().as_deref() == Some("23505")) =>
                        {
                            sqlx::query_scalar::<_, i64>(
                                "SELECT id FROM sellers WHERE auth_issuer = $1 AND auth_sub = $2",
                            )
                            .bind(&identity.issuer)
                            .bind(&identity.subject)
                            .fetch_optional(&mut *tx)
                            .await?
                            .ok_or_else(auth_failure)?
                        }
                        _ => return Err(auth_failure()),
                    }
                }
            }
        }
    };
    tx.commit().await?;
    let token = auth::issue(
        &state
            .config
            .shop
            .as_ref()
            .ok_or(ApiError::not_found("Not found"))?
            .token_secret,
        now(),
        sid,
    );
    tracing::info!(seller = sid, "seller signed in with Reka Bytes");
    Ok((
        StatusCode::OK,
        Json(json!({
            "token": token,
            "seller": { "id": sid, "email": identity.email, "name": identity.name },
        })),
    ))
}

pub(crate) async fn exchange_profile(
    reka: &Reka,
    client: Client,
    http: &reqwest::Client,
    code: String,
    nonce: String,
    verifier: String,
) -> Result<Identity, ApiError> {
    let tokens = client
        .exchange_code(AuthorizationCode::new(code))
        .map_err(|_| auth_failure())?
        .set_pkce_verifier(PkceCodeVerifier::new(verifier))
        .request_async(http)
        .await
        .map_err(|_| auth_failure())?;
    let token = tokens.id_token().ok_or_else(auth_failure)?;
    let id_verifier = client.id_token_verifier();
    let claims = token
        .claims(&id_verifier, &Nonce::new(nonce))
        .map_err(|_| auth_failure())?;
    if let Some(expected) = claims.access_token_hash() {
        let algorithm = token.signing_alg().map_err(|_| auth_failure())?;
        let key = token
            .signing_key(&id_verifier)
            .map_err(|_| auth_failure())?;
        let actual = AccessTokenHash::from_token(tokens.access_token(), algorithm, key)
            .map_err(|_| auth_failure())?;
        if actual != *expected {
            return Err(auth_failure());
        }
    }
    let subject = claims.subject().as_str();
    if subject.is_empty() || subject.len() > 255 {
        return Err(auth_failure());
    }
    // The userinfo endpoint is the authoritative source for profile fields.
    let mut email: Option<String> = None;
    let mut name: Option<String> = None;
    let user: CoreUserInfoClaims = client
        .user_info(
            tokens.access_token().to_owned(),
            Some(claims.subject().clone()),
        )
        .map_err(|_| auth_failure())?
        .request_async(http)
        .await
        .map_err(|_| auth_failure())?;
    if user.subject().as_str() != subject {
        return Err(auth_failure());
    }
    if let Some(value) = user
        .email()
        .map(|v| v.as_str().to_owned())
        .filter(|v| v.len() <= 320)
    {
        email = Some(value);
    }
    if let Some(value) = user
        .name()
        .and_then(|v| v.get(None).map(|v| v.as_str().to_owned()))
        .filter(|v| v.len() <= 256)
    {
        name = Some(value);
    }
    Ok(Identity {
        issuer: reka.issuer.as_str().to_owned(),
        subject: subject.to_owned(),
        email: email.map(|e| e.to_lowercase()),
        name,
    })
}
