use openidconnect::{ClientId, ClientSecret, IssuerUrl, RedirectUrl};
use std::{env, net::SocketAddr, path::PathBuf};

/// Seller console sessions. Sellers sign in and register only through
/// Reka Bytes; there is no password or operator account.
pub struct Shop {
    pub token_secret: String,
}

/// Super-admin console: one shared secret key, signed in over HTTPS and
/// turned into the same JWT shape as the other sessions.
pub struct Admin {
    pub password: String,
    pub token_secret: String,
}

/// Web push (VAPID) for seller order alerts. Both VAPID keys together turn
/// it on; empty keeps it off and the console falls back to chime + poll.
#[derive(Clone)]
pub struct Push {
    pub public_key: String,
    pub private_key: String,
    pub subject: String,
}

/// Reka Bytes OIDC settings (rekabytes-auth), same contract as Rooxcode's
/// AccountLogin. None turns Reka sign-in off, and then nobody can sign in.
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
    /// None turns the admin API off.
    pub admin: Option<Admin>,
    /// None turns web push off.
    pub push: Option<Push>,
    pub reka: Option<Reka>,
    /// Reka Bytes client for customer sign-in on orderlah.my. None keeps
    /// checkout open to anonymous device orders (development fallback).
    pub reka_web: Option<Reka>,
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
        let token_secret = var("SHOP_TOKEN_SECRET");
        let shop = if token_secret.is_empty() {
            None
        } else {
            if production && token_secret.len() < 32 {
                return Err("Production needs a SHOP_TOKEN_SECRET of 32+ characters".into());
            }
            Some(Shop { token_secret })
        };
        let admin_password = var("ADMIN_PASSWORD");
        let admin_secret = var("ADMIN_TOKEN_SECRET");
        let admin = match (admin_password.is_empty(), admin_secret.is_empty()) {
            (true, true) => None,
            (false, false) => {
                if admin_password.chars().count() < 12 {
                    return Err("ADMIN_PASSWORD must be at least 12 characters".into());
                }
                if production && admin_secret.len() < 32 {
                    return Err("Production needs an ADMIN_TOKEN_SECRET of 32+ characters".into());
                }
                Some(Admin {
                    password: admin_password,
                    token_secret: admin_secret,
                })
            }
            _ => return Err("ADMIN_PASSWORD and ADMIN_TOKEN_SECRET must be set together".into()),
        };
        let vapid_public = var("VAPID_PUBLIC_KEY");
        let vapid_private = var("VAPID_PRIVATE_KEY");
        let push = match (vapid_public.is_empty(), vapid_private.is_empty()) {
            (true, true) => None,
            (false, false) => Some(Push {
                public_key: vapid_public,
                private_key: vapid_private,
                subject: match var("VAPID_SUBJECT").as_str() {
                    "" => "mailto:admin@orderlah.my".to_owned(),
                    v => v.to_owned(),
                },
            }),
            _ => return Err("VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be set together".into()),
        };
        let reka = reka_from_env(
            var,
            production,
            "REKA_AUTH_ISSUER",
            "REKA_AUTH_CLIENT_ID",
            "REKA_AUTH_CLIENT_SECRET",
            "SHOP_CONSOLE_URL",
            "seller",
        )?;
        let reka_web = reka_from_env(
            var,
            production,
            "REKA_WEB_ISSUER",
            "REKA_WEB_CLIENT_ID",
            "REKA_WEB_CLIENT_SECRET",
            "REKA_WEB_URL",
            "customer",
        )?;
        let r2 = crate::storage::R2::from_env(var, production)?;
        Ok(Self {
            bind,
            database_url,
            upload_dir,
            timezone,
            shop,
            admin,
            push,
            reka,
            reka_web,
            r2,
        })
    }
}

/// Shared parser for the two Reka Bytes OIDC clients (seller console and
/// customer web). All three values empty turns one off; a partial set fails.
fn reka_from_env(
    var: impl Fn(&str) -> String,
    production: bool,
    issuer_key: &str,
    id_key: &str,
    secret_key: &str,
    url_key: &str,
    who: &str,
) -> Result<Option<Reka>, String> {
    let issuer = var(issuer_key);
    let client_id = var(id_key);
    let client_secret = var(secret_key);
    let public_url = var(url_key);
    if issuer.is_empty() && client_id.is_empty() && client_secret.is_empty() {
        return Ok(None);
    }
    if issuer.is_empty()
        || client_id.is_empty()
        || client_secret.len() < 32
        || public_url.is_empty()
    {
        return Err(format!(
            "Reka {who} sign-in needs {issuer_key}, {id_key}, a {secret_key} of 32+ and {url_key}"
        ));
    }
    let issuer_url = reqwest::Url::parse(&issuer).map_err(|_| format!("Invalid {issuer_key}"))?;
    let site_url = reqwest::Url::parse(&public_url).map_err(|_| format!("Invalid {url_key}"))?;
    for url in [&issuer_url, &site_url] {
        let local_http = !production
            && url.scheme() == "http"
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if url.scheme() != "https" && !local_http {
            return Err(format!(
                "Reka {who} sign-in requires HTTPS except for local development"
            ));
        }
        if url.host_str().is_none()
            || url.query().is_some()
            || url.fragment().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
        {
            return Err(format!("Invalid Reka {who} sign-in URL"));
        }
    }
    Ok(Some(Reka {
        issuer: IssuerUrl::new(issuer).map_err(|_| format!("Invalid {issuer_key}"))?,
        client_id: ClientId::new(client_id),
        client_secret: ClientSecret::new(client_secret),
        redirect: RedirectUrl::new(
            site_url
                .join("/auth/callback")
                .map_err(|_| format!("Invalid {url_key}"))?
                .into(),
        )
        .map_err(|_| format!("Invalid Reka {who} callback URL"))?,
        secure: site_url.scheme() == "https",
    }))
}
