use openidconnect::{ClientId, ClientSecret, IssuerUrl, RedirectUrl};
use std::{env, net::SocketAddr, path::PathBuf};

/// Platform operator account (SHOP_USERNAME / SHOP_PASSWORD). Optional:
/// sellers register through Reka Bytes sign-in and are never the operator.
pub struct Operator {
    pub username: String,
    pub password: String,
}

pub struct Shop {
    /// None turns the operator password form off; sellers still sign in.
    pub operator: Option<Operator>,
    pub token_secret: String,
}

/// Reka Bytes OIDC settings (rekabytes-auth), same contract as Rooxcode's
/// AccountLogin. None turns Reka sign-in off; the operator password stays.
pub struct Reka {
    pub issuer: IssuerUrl,
    pub client_id: ClientId,
    pub client_secret: ClientSecret,
    /// {SHOP_CONSOLE_URL}/auth/callback, registered with the auth service.
    pub redirect: RedirectUrl,
    /// True when the console origin is https; sets Secure cookies.
    pub secure: bool,
}

pub struct Config {
    pub bind: SocketAddr,
    pub database_url: orderlah_db::DatabaseUrl,
    pub upload_dir: PathBuf,
    pub timezone: String,
    /// None turns the shop API off.
    pub shop: Option<Shop>,
    pub reka: Option<Reka>,
    /// None keeps uploads on UPLOAD_DIR, served at /uploads.
    pub r2: Option<crate::storage::R2>,
}

fn var(name: &str) -> String {
    env::var(name).unwrap_or_default().trim().to_owned()
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let production = match var("ENV").as_str() {
            "" | "development" => false,
            "production" => true,
            _ => return Err("ENV must be development or production".into()),
        };
        let bind = match var("BIND_ADDR").as_str() {
            "" => return Err("BIND_ADDR is not set".into()),
            v => v.to_owned(),
        }
        .parse()
        .map_err(|_| "BIND_ADDR must be host:port")?;
        let raw = var("DATABASE_URL");
        if raw.is_empty() {
            return Err("DATABASE_URL is required".into());
        }
        let database_url = orderlah_db::DatabaseUrl::parse(&raw).map_err(|e| e.to_string())?;
        let upload_dir = PathBuf::from(match var("UPLOAD_DIR").as_str() {
            "" => "uploads".to_owned(),
            v => v.to_owned(),
        });
        let timezone = match var("SHOP_TIMEZONE").as_str() {
            "" => "Asia/Kuala_Lumpur".to_owned(),
            v => v.to_owned(),
        };
        let (username, password, token_secret) = (
            var("SHOP_USERNAME"),
            var("SHOP_PASSWORD"),
            var("SHOP_TOKEN_SECRET"),
        );
        let shop = if token_secret.is_empty() {
            None
        } else {
            if production && token_secret.len() < 32 {
                return Err("Production needs a SHOP_TOKEN_SECRET of 32+ characters".into());
            }
            let operator = match (username.is_empty(), password.is_empty()) {
                (true, true) => None,
                (false, false) => {
                    if production && password.len() < 8 {
                        return Err("Production needs a SHOP_PASSWORD of 8+ characters".into());
                    }
                    Some(Operator { username, password })
                }
                _ => return Err("Set SHOP_USERNAME and SHOP_PASSWORD together, or neither".into()),
            };
            Some(Shop {
                operator,
                token_secret,
            })
        };
        let reka = {
            let issuer = var("REKA_AUTH_ISSUER");
            let client_id = var("REKA_AUTH_CLIENT_ID");
            let client_secret = var("REKA_AUTH_CLIENT_SECRET");
            let console = var("SHOP_CONSOLE_URL");
            if issuer.is_empty() && client_id.is_empty() && client_secret.is_empty() {
                None
            } else {
                if issuer.is_empty()
                    || client_id.is_empty()
                    || client_secret.len() < 32
                    || console.is_empty()
                {
                    return Err(
                        "Reka sign-in needs REKA_AUTH_ISSUER, REKA_AUTH_CLIENT_ID, a REKA_AUTH_CLIENT_SECRET of 32+ and SHOP_CONSOLE_URL"
                            .into(),
                );
                }
                let issuer_url =
                    reqwest::Url::parse(&issuer).map_err(|_| "Invalid REKA_AUTH_ISSUER")?;
                let console_url =
                    reqwest::Url::parse(&console).map_err(|_| "Invalid SHOP_CONSOLE_URL")?;
                for url in [&issuer_url, &console_url] {
                    let local_http = !production
                        && url.scheme() == "http"
                        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
                    if url.scheme() != "https" && !local_http {
                        return Err(
                            "Reka sign-in requires HTTPS except for local development".into()
                        );
                    }
                    if url.host_str().is_none()
                        || url.query().is_some()
                        || url.fragment().is_some()
                        || !url.username().is_empty()
                        || url.password().is_some()
                    {
                        return Err("Invalid Reka sign-in URL".into());
                    }
                }
                Some(Reka {
                    issuer: IssuerUrl::new(issuer).map_err(|_| "Invalid REKA_AUTH_ISSUER")?,
                    client_id: ClientId::new(client_id),
                    client_secret: ClientSecret::new(client_secret),
                    redirect: RedirectUrl::new(
                        console_url
                            .join("/auth/callback")
                            .map_err(|_| "Invalid SHOP_CONSOLE_URL")?
                            .into(),
                    )
                    .map_err(|_| "Invalid Reka callback URL")?,
                    secure: console_url.scheme() == "https",
                })
            }
        };
        let r2 = crate::storage::R2::from_env(var, production)?;
        Ok(Self {
            bind,
            database_url,
            upload_dir,
            timezone,
            shop,
            reka,
            r2,
        })
    }
}
