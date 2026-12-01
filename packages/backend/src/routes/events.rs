//! Server-Sent Events for live order status. Chosen over webhooks (which are
//! server-to-server, not browser-facing) and over the old 5s polling: the
//! browser opens one long-lived GET, the backend pings it whenever a row
//! changes, and the client refetches through the existing REST endpoint.
//! A KeepAlive comment frame every 15s keeps Cloudflare and browsers from
//! closing an idle stream; EventSource reconnects on its own if it drops.

use axum::{
    extract::{Path, Query, State},
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::stream::{Stream, StreamExt};
use serde::Deserialize;
use std::convert::Infallible;
use tokio_stream::wrappers::BroadcastStream;

use crate::{AppState, routes::shop::SellerAuth};

#[derive(Deserialize)]
pub struct EventsQuery {
    #[serde(default)]
    id: String,
}

/// The event only carries "something changed"; the client refetches. `1` when
/// it matches the watched order, `0` otherwise (so a shared stream can be
/// filtered cheaply on the client without reconnecting).
fn changed_to_event(changed: &(i64, String), watch: &str) -> Event {
    let hit = watch.is_empty() || changed.1 == watch;
    Event::default()
        .event("changed")
        .data(if hit { "1" } else { "0" })
}

/// Customer tracker: streams changes for one order (by id or code).
/// GET /v1/orders/{id}/events
pub async fn order_events(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let internal: Option<String> =
        sqlx::query_scalar("SELECT id FROM orders WHERE id = $1 OR code = $1")
            .bind(&id)
            .fetch_optional(state.store.pool())
            .await
            .ok()
            .flatten();
    let watch = internal.unwrap_or(id);
    stream_events(state.order_events.subscribe(), watch)
}

/// Seller board: streams changes for orders (optionally one order id).
/// GET /v1/shop/orders/events (behind require_shop, hence SellerAuth).
pub async fn shop_events(
    State(state): State<AppState>,
    axum::Extension(_user): axum::Extension<SellerAuth>,
    Query(query): Query<EventsQuery>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    stream_events(state.order_events.subscribe(), query.id)
}

fn stream_events(
    rx: tokio::sync::broadcast::Receiver<(i64, String)>,
    watch: String,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let source = BroadcastStream::new(rx).filter_map(move |event| {
        let watch = watch.clone();
        async move {
            let item = match event {
                Ok(changed) => changed_to_event(&changed, &watch),
                Err(_) => Event::default().event("resync").data("lagged"),
            };
            Some(Ok::<_, Infallible>(item))
        }
    });
    let hello = futures_util::stream::once(async {
        Ok::<_, Infallible>(Event::default().event("hello").data("ok"))
    });
    Sse::new(Box::pin(hello.chain(source))).keep_alive(
        KeepAlive::new()
            .interval(std::time::Duration::from_secs(15))
            .text("ping"),
    )
}
