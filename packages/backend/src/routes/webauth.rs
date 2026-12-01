//! Customer sign-in through Reka Bytes (rekabytes-auth), the same OIDC dance
//! as the seller console but with the orderlah-web client. Placing an order
//! requires one of these sessions once REKA_WEB_* is configured.

use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::Row;

use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
    now,
    routes::reka::{auth_failure, exchange_profile, oidc_client},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(enabled))
        .route("/start", post(start))
        .route("/callback", post(callback))
}

async fn enabled(State(state): State<AppState>) -> Json<Value> {
    Json(json!({ "reka": state.config.reka_web.is_some() }))
}

async fn start(State(state): State<AppState>) -> ApiResult<Json<Value>> {
    let reka = state
        .config
        .reka_web
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?;
    let (client, _http) = oidc_client(reka).await?;
    let (challenge, verifier) = openidconnect::PkceCodeChallenge::new_random_sha256();
    let (url, csrf, nonce) = client
        .authorize_url(
            openidconnect::core::CoreAuthenticationFlow::AuthorizationCode,
            openidconnect::CsrfToken::new_random,
            openidconnect::Nonce::new_random,
        )
        .set_pkce_challenge(challenge)
        .add_scope(openidconnect::Scope::new("openid".into()))
        .add_scope(openidconnect::Scope::new("email".into()))
        .add_scope(openidconnect::Scope::new("profile".into()))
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
    .bind(now() + 600)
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

async fn callback(
    State(state): State<AppState>,
    Json(input): Json<CallbackInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let reka = state
        .config
        .reka_web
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
        client,
        &http,
        input.code,
        flow.get("nonce"),
        flow.get("verifier"),
    )
    .await?;

    let mut tx = state.store.tx().await?;
    let existing: Option<i64> =
        sqlx::query_scalar("SELECT id FROM customers WHERE auth_issuer = $1 AND auth_sub = $2")
            .bind(&identity.issuer)
            .bind(&identity.subject)
            .fetch_optional(&mut *tx)
            .await?;
    let cid = match existing {
        Some(cid) => {
            sqlx::query("UPDATE customers SET email = $2, name = $3 WHERE id = $1")
                .bind(cid)
                .bind(&identity.email)
                .bind(identity.name.as_deref().unwrap_or("Customer"))
                .execute(&mut *tx)
                .await?;
            cid
        }
        None => {
            let name = identity
                .name
                .clone()
                .or_else(|| {
                    identity
                        .email
                        .clone()
                        .map(|e| e.split('@').next().unwrap_or("Customer").to_owned())
                })
                .unwrap_or_else(|| "Customer".into());
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO customers (email, name, auth_issuer, auth_sub) VALUES ($1, $2, $3, $4) RETURNING id",
            )
            .bind(&identity.email)
            .bind(&name)
            .bind(&identity.issuer)
            .bind(&identity.subject)
            .fetch_one(&mut *tx)
            .await
            .map_err(|error| {
                if error
                    .as_database_error()
                    .is_some_and(|e| e.code().as_deref() == Some("23505"))
                {
                    auth_failure()
                } else {
                    tracing::error!(%error, "customer upsert failed");
                    ApiError::storage()
                }
            })?
        }
    };
    tx.commit().await?;
    let secret = &state
        .config
        .shop
        .as_ref()
        .ok_or(ApiError::not_found("Not found"))?
        .token_secret;
    tracing::info!(customer = cid, "customer signed in with Reka Bytes");
    Ok((
        StatusCode::OK,
        Json(json!({
            "token": auth::issue_customer(secret, now(), cid),
            "customer": { "id": cid, "email": identity.email, "name": identity.name },
        })),
    ))
}
