//! Bundles: a set price for a list of choices, such as "one main, any drink,
//! add-ons". The seller decides which items each choice allows and what they
//! cost on top. This module owns the rules, so the basket and the order price
//! a bundle the same way and the browser only ever sends picks, never prices.

use axum::{
    Extension, Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, put},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{PgConnection, Row, postgres::PgRow};
use std::collections::{HashMap, HashSet};

use super::shop::{SellerAuth, owned_shop, scope};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    models,
};

const MAX_PRICE: i32 = 1_000_000;
const MAX_CHOICES: usize = 10;
const MAX_PICKS: i32 = 10;
const MAX_ITEMS: usize = 200;

// ---------------------------------------------------------------- rules

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// Only the listed items, each included or at an extra charge.
    Items,
    /// Anything from the chosen categories, or the whole menu.
    Categories,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChoiceItem {
    pub product_id: i64,
    /// Sen on top of the bundle price; 0 means included.
    #[serde(default)]
    pub extra: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Choice {
    /// Stable within the bundle; 0 or missing asks the server for a new one.
    #[serde(default)]
    pub id: i64,
    pub name: String,
    pub mode: Mode,
    #[serde(default)]
    pub items: Vec<ChoiceItem>,
    #[serde(default)]
    pub category_ids: Vec<i64>,
    #[serde(default)]
    pub whole_menu: bool,
    /// Menu price in sen covered by the bundle; pricier items add the
    /// difference. None includes everything.
    #[serde(default)]
    pub included_up_to: Option<i32>,
    /// Required choices need exactly this many; optional ones at most.
    pub max: i32,
    pub required: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Pick {
    pub choice_id: i64,
    pub product_id: i64,
    pub qty: i32,
}

pub struct MenuItem {
    pub id: i64,
    pub name: String,
    pub price: i32,
    pub category_id: Option<i64>,
    pub is_available: bool,
}

/// What the customer chose, with names and charges as they are right now.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedItem {
    pub choice_id: i64,
    pub product_id: i64,
    pub name: String,
    pub qty: i32,
    /// Sen for the whole pick (extra charge times qty).
    pub extra: i32,
}

#[derive(Debug, PartialEq)]
pub struct Priced {
    pub price: i32,
    pub picks: Vec<PickedItem>,
}

/// Extra charge for `item` in this choice, or None when it is not allowed.
fn extra_for(choice: &Choice, item: &MenuItem) -> Option<i32> {
    match choice.mode {
        Mode::Items => choice
            .items
            .iter()
            .find(|i| i.product_id == item.id)
            .map(|i| i.extra),
        Mode::Categories => {
            let allowed = choice.whole_menu
                || item
                    .category_id
                    .is_some_and(|c| choice.category_ids.contains(&c));
            allowed.then(|| {
                choice
                    .included_up_to
                    .map_or(0, |limit| (item.price - limit).max(0))
            })
        }
    }
}

/// Checks the picks against the bundle and returns the price of one bundle.
/// The error is a sentence for the customer.
pub fn price_picks(
    base: i32,
    choices: &[Choice],
    menu: &HashMap<i64, MenuItem>,
    picks: &[Pick],
) -> Result<Priced, String> {
    if let Some(stray) = picks
        .iter()
        .find(|p| !choices.iter().any(|c| c.id == p.choice_id))
    {
        return Err(match menu.get(&stray.product_id) {
            Some(item) => format!("{} is no longer part of this bundle", item.name),
            None => "This bundle has changed. Please choose again".into(),
        });
    }
    let mut total = i64::from(base);
    let mut picked = Vec::new();
    for choice in choices {
        let mut count: i64 = 0;
        let mut merged: Vec<(i64, i64)> = Vec::new();
        for pick in picks.iter().filter(|p| p.choice_id == choice.id) {
            if !(1..=MAX_PICKS).contains(&pick.qty) {
                return Err("Check how many items you picked".into());
            }
            count += i64::from(pick.qty);
            match merged.iter_mut().find(|(id, _)| *id == pick.product_id) {
                Some((_, qty)) => *qty += i64::from(pick.qty),
                None => merged.push((pick.product_id, i64::from(pick.qty))),
            }
        }
        if count > i64::from(choice.max) {
            return Err(format!("{}: pick {} at most", choice.name, choice.max));
        }
        if choice.required && count < i64::from(choice.max) {
            return Err(format!("{}: pick {}", choice.name, choice.max));
        }
        for (product_id, qty) in merged {
            let item = menu
                .get(&product_id)
                .ok_or("An item in this bundle is no longer on the menu")?;
            let extra = extra_for(choice, item)
                .ok_or_else(|| format!("{} is no longer part of this bundle", item.name))?;
            if !item.is_available {
                return Err(format!("{} is sold out", item.name));
            }
            let extra = i64::from(extra) * qty;
            total += extra;
            picked.push(PickedItem {
                choice_id: choice.id,
                product_id,
                name: item.name.clone(),
                // Bounded by choice.max above, so both conversions fit.
                qty: qty as i32,
                extra: i32::try_from(extra).map_err(|_| "Order total is too large")?,
            });
        }
    }
    Ok(Priced {
        price: i32::try_from(total).map_err(|_| "Order total is too large")?,
        picks: picked,
    })
}

// ---------------------------------------------------------------- storage

pub struct Bundle {
    pub id: i64,
    pub name: String,
    pub price: i32,
    pub image: Option<String>,
    pub is_available: bool,
    pub choices: Vec<Choice>,
}

fn choices_of(row: &PgRow) -> Vec<Choice> {
    serde_json::from_str(&row.get::<String, _>("choices")).unwrap_or_else(|error| {
        tracing::error!(%error, bundle = row.get::<i64, _>("id"), "unreadable bundle choices");
        vec![]
    })
}

/// Loads the given bundles of one shop, keyed by id.
pub async fn load(
    conn: &mut PgConnection,
    shop_id: i64,
    ids: &[i64],
) -> ApiResult<HashMap<i64, Bundle>> {
    Ok(sqlx::query(
        "SELECT id, name, price, image, is_available, choices::text AS choices
         FROM bundles WHERE shop_id = $1 AND id = ANY($2)",
    )
    .bind(shop_id)
    .bind(ids)
    .fetch_all(conn)
    .await?
    .iter()
    .map(|r| {
        let id = r.get("id");
        (
            id,
            Bundle {
                id,
                name: r.get("name"),
                price: r.get("price"),
                image: r.get("image"),
                is_available: r.get("is_available"),
                choices: choices_of(r),
            },
        )
    })
    .collect())
}

pub async fn menu(conn: &mut PgConnection, shop_id: i64) -> ApiResult<HashMap<i64, MenuItem>> {
    Ok(sqlx::query(
        "SELECT id, name, price, category_id, is_available FROM products WHERE shop_id = $1",
    )
    .bind(shop_id)
    .fetch_all(conn)
    .await?
    .iter()
    .map(|r| {
        let id = r.get("id");
        (
            id,
            MenuItem {
                id,
                name: r.get("name"),
                price: r.get("price"),
                category_id: r.get("category_id"),
                is_available: r.get("is_available"),
            },
        )
    })
    .collect())
}

impl Bundle {
    pub fn priced(&self, menu: &HashMap<i64, MenuItem>, picks: &[Pick]) -> Result<Priced, String> {
        // An unreadable or empty bundle must never sell at its bare price.
        if !self.is_available || self.choices.is_empty() {
            return Err(format!("{} is not available right now", self.name));
        }
        price_picks(self.price, &self.choices, menu, picks)
    }
}

pub const BUNDLE_SELECT: &str = "SELECT b.id, b.shop_id, b.name, b.description, b.price, b.image, b.is_available, b.choices::text AS choices, b.created_at, s.name AS shop_name FROM bundles b JOIN shops s ON s.id = b.shop_id";

pub fn bundle_json(row: &PgRow) -> Value {
    json!({
        "id": row.get::<i64, _>("id"),
        "shopId": row.get::<i64, _>("shop_id"),
        "shopName": row.get::<String, _>("shop_name"),
        "name": row.get::<String, _>("name"),
        "description": row.get::<String, _>("description"),
        "price": row.get::<i32, _>("price"),
        "image": row.get::<Option<String>, _>("image"),
        "isAvailable": row.get::<bool, _>("is_available"),
        "choices": choices_of(row),
        "createdAt": row.get::<i64, _>("created_at"),
    })
}

// ---------------------------------------------------------------- seller API

/// Nested under the authenticated shop router.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list_bundles).post(create_bundle))
        .route(
            "/{id}",
            put(update_bundle)
                .patch(toggle_bundle)
                .delete(delete_bundle),
        )
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BundleInput {
    shop_id: i64,
    name: String,
    #[serde(default)]
    description: String,
    price: i32,
    #[serde(default)]
    image: Option<String>,
    #[serde(default = "yes")]
    is_available: bool,
    choices: Vec<Choice>,
}

struct CleanBundle {
    shop_id: i64,
    name: String,
    description: String,
    price: i32,
    image: Option<String>,
    is_available: bool,
    choices: String,
}

/// Validates the input and drops whatever the chosen mode does not use.
fn clean_choices(input: Vec<Choice>) -> ApiResult<Vec<Choice>> {
    if input.is_empty() {
        return Err(ApiError::invalid("Add at least one choice"));
    }
    if input.len() > MAX_CHOICES {
        return Err(ApiError::invalid(format!(
            "A bundle can have up to {MAX_CHOICES} choices"
        )));
    }
    let mut next_id = input.iter().map(|c| c.id).max().unwrap_or(0).max(0);
    let mut seen = HashSet::new();
    let mut choices = Vec::with_capacity(input.len());
    for mut choice in input {
        choice.name = models::text(&choice.name, "Choice name", 50, true)?;
        if !(1..=MAX_PICKS).contains(&choice.max) {
            return Err(ApiError::invalid(format!(
                "{}: customers can pick 1 to {MAX_PICKS} items",
                choice.name
            )));
        }
        match choice.mode {
            Mode::Items => {
                choice.category_ids.clear();
                choice.whole_menu = false;
                choice.included_up_to = None;
                if choice.items.is_empty() || choice.items.len() > MAX_ITEMS {
                    return Err(ApiError::invalid(format!(
                        "{}: add at least one item",
                        choice.name
                    )));
                }
                let mut ids = HashSet::new();
                choice.items.retain(|i| ids.insert(i.product_id));
                if choice
                    .items
                    .iter()
                    .any(|i| !(0..=MAX_PRICE).contains(&i.extra))
                {
                    return Err(ApiError::invalid(format!(
                        "{}: extra charges must be between RM 0 and RM 10,000",
                        choice.name
                    )));
                }
            }
            Mode::Categories => {
                choice.items.clear();
                if choice.whole_menu {
                    choice.category_ids.clear();
                } else if choice.category_ids.is_empty() || choice.category_ids.len() > MAX_ITEMS {
                    return Err(ApiError::invalid(format!(
                        "{}: choose at least one category",
                        choice.name
                    )));
                }
                if choice
                    .included_up_to
                    .is_some_and(|v| !(0..=MAX_PRICE).contains(&v))
                {
                    return Err(ApiError::invalid(format!(
                        "{}: the included price must be between RM 0 and RM 10,000",
                        choice.name
                    )));
                }
            }
        }
        if choice.id <= 0 || !seen.insert(choice.id) {
            next_id += 1;
            choice.id = next_id;
            seen.insert(choice.id);
        }
        choices.push(choice);
    }
    Ok(choices)
}

async fn clean_bundle(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    input: BundleInput,
    seller: i64,
) -> ApiResult<CleanBundle> {
    if !(0..=MAX_PRICE).contains(&input.price) {
        return Err(ApiError::invalid(
            "Price must be between RM 0 and RM 10,000",
        ));
    }
    let name = models::text(&input.name, "Name", 80, true)?;
    let description = models::text(&input.description, "Description", 500, false)?;
    let image = models::image(input.image.as_deref(), "Image")?;
    let choices = clean_choices(input.choices)?;
    if !owned_shop(tx, input.shop_id, seller).await? {
        return Err(ApiError::invalid("Choose a shop for this bundle"));
    }
    let products: HashSet<i64> = choices
        .iter()
        .flat_map(|c| c.items.iter().map(|i| i.product_id))
        .collect();
    let categories: HashSet<i64> = choices
        .iter()
        .flat_map(|c| c.category_ids.iter().copied())
        .collect();
    for (table, ids, message) in [
        (
            "products",
            products,
            "An item in this bundle is not on this shop's menu",
        ),
        (
            "categories",
            categories,
            "That category belongs to another shop",
        ),
    ] {
        let ids: Vec<i64> = ids.into_iter().collect();
        let found: i64 = sqlx::query_scalar(&format!(
            "SELECT COUNT(*) FROM {table} WHERE shop_id = $1 AND id = ANY($2)"
        ))
        .bind(input.shop_id)
        .bind(&ids)
        .fetch_one(&mut **tx)
        .await?;
        if found != ids.len() as i64 {
            return Err(ApiError::invalid(message));
        }
    }
    Ok(CleanBundle {
        shop_id: input.shop_id,
        name,
        description,
        price: input.price,
        image,
        is_available: input.is_available,
        choices: serde_json::to_string(&choices).expect("serializable"),
    })
}

async fn fetch_bundle(state: &AppState, id: i64, seller: i64) -> ApiResult<Value> {
    sqlx::query(&format!(
        "{BUNDLE_SELECT} WHERE b.id = $1 AND {}",
        scope("s.id", 2)
    ))
    .bind(id)
    .bind(seller)
    .fetch_optional(state.store.pool())
    .await?
    .map(|row| bundle_json(&row))
    .ok_or_else(|| ApiError::not_found("Bundle not found"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BundleQuery {
    #[serde(default)]
    shop_id: i64,
}

async fn list_bundles(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Query(query): Query<BundleQuery>,
) -> ApiResult<Json<Value>> {
    let rows = sqlx::query(&format!(
        "{BUNDLE_SELECT} WHERE ($1::BIGINT = 0 OR b.shop_id = $1) AND {} ORDER BY s.name, b.id",
        scope("s.id", 2)
    ))
    .bind(query.shop_id)
    .bind(user.0)
    .fetch_all(state.store.pool())
    .await?;
    Ok(Json(Value::Array(rows.iter().map(bundle_json).collect())))
}

async fn create_bundle(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Json(input): Json<BundleInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let mut tx = state.store.tx().await?;
    let b = clean_bundle(&mut tx, input, user.0).await?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO bundles (shop_id, name, description, price, image, is_available, choices)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING id",
    )
    .bind(b.shop_id)
    .bind(&b.name)
    .bind(&b.description)
    .bind(b.price)
    .bind(&b.image)
    .bind(b.is_available)
    .bind(&b.choices)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(fetch_bundle(&state, id, user.0).await?),
    ))
}

async fn update_bundle(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<BundleInput>,
) -> ApiResult<Json<Value>> {
    let mut tx = state.store.tx().await?;
    let b = clean_bundle(&mut tx, input, user.0).await?;
    let n = sqlx::query(&format!(
        "UPDATE bundles SET shop_id = $1, name = $2, description = $3, price = $4, image = $5,
           is_available = $6, choices = $7::jsonb
         WHERE id = $8 AND {}",
        scope("shop_id", 9)
    ))
    .bind(b.shop_id)
    .bind(&b.name)
    .bind(&b.description)
    .bind(b.price)
    .bind(&b.image)
    .bind(b.is_available)
    .bind(&b.choices)
    .bind(id)
    .bind(user.0)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Bundle not found"));
    }
    tx.commit().await?;
    Ok(Json(fetch_bundle(&state, id, user.0).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BundleToggle {
    is_available: bool,
}

async fn toggle_bundle(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
    Json(input): Json<BundleToggle>,
) -> ApiResult<Json<Value>> {
    let n = sqlx::query(&format!(
        "UPDATE bundles SET is_available = $1 WHERE id = $2 AND {}",
        scope("shop_id", 3)
    ))
    .bind(input.is_available)
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Bundle not found"));
    }
    Ok(Json(fetch_bundle(&state, id, user.0).await?))
}

async fn delete_bundle(
    State(state): State<AppState>,
    Extension(user): Extension<SellerAuth>,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let n = sqlx::query(&format!(
        "DELETE FROM bundles WHERE id = $1 AND {}",
        scope("shop_id", 2)
    ))
    .bind(id)
    .bind(user.0)
    .execute(state.store.pool())
    .await?
    .rows_affected();
    if n == 0 {
        return Err(ApiError::not_found("Bundle not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: i64, price: i32, category: Option<i64>) -> (i64, MenuItem) {
        (
            id,
            MenuItem {
                id,
                name: format!("Item {id}"),
                price,
                category_id: category,
                is_available: true,
            },
        )
    }

    fn menu() -> HashMap<i64, MenuItem> {
        HashMap::from([
            item(1, 1200, Some(1)),
            item(2, 1500, Some(1)),
            item(3, 600, Some(2)),
            item(4, 1050, Some(2)),
            item(5, 300, None),
        ])
    }

    fn choice(id: i64, mode: Mode, max: i32, required: bool) -> Choice {
        Choice {
            id,
            name: format!("Choice {id}"),
            mode,
            items: vec![],
            category_ids: vec![],
            whole_menu: false,
            included_up_to: None,
            max,
            required,
        }
    }

    /// One main (item 2 costs RM 4 more), two drinks up to RM 6, one add-on.
    fn choices() -> Vec<Choice> {
        let mut main = choice(1, Mode::Items, 1, true);
        main.items = [(1, 0), (2, 400)]
            .map(|(product_id, extra)| ChoiceItem { product_id, extra })
            .into();
        let mut drinks = choice(2, Mode::Categories, 2, true);
        drinks.category_ids = vec![2];
        drinks.included_up_to = Some(600);
        let mut addons = choice(3, Mode::Items, 3, false);
        addons.items = vec![ChoiceItem {
            product_id: 5,
            extra: 150,
        }];
        vec![main, drinks, addons]
    }

    fn picks(list: &[(i64, i64, i32)]) -> Vec<Pick> {
        list.iter()
            .map(|&(choice_id, product_id, qty)| Pick {
                choice_id,
                product_id,
                qty,
            })
            .collect()
    }

    fn price(list: &[(i64, i64, i32)]) -> Result<i32, String> {
        price_picks(1590, &choices(), &menu(), &picks(list)).map(|p| p.price)
    }

    #[test]
    fn adds_extras_and_repeats() {
        assert_eq!(price(&[(1, 1, 1), (2, 3, 2)]), Ok(1590));
        // 15.90 + 4.00 main + 4.50 pricier drink + 2 x 1.50 add-on
        assert_eq!(
            price(&[(1, 2, 1), (2, 4, 1), (2, 3, 1), (3, 5, 2)]),
            Ok(2740)
        );
    }

    #[test]
    fn required_choices_must_be_complete() {
        assert_eq!(
            price(&[(1, 1, 1), (2, 3, 1)]),
            Err("Choice 2: pick 2".into())
        );
        assert!(price(&[]).is_err());
    }

    #[test]
    fn refuses_too_many_or_odd_quantities() {
        assert!(price(&[(1, 1, 1), (2, 3, 2), (3, 5, 4)]).is_err());
        assert!(price(&[(1, 1, 1), (2, 3, 3), (2, 4, -1)]).is_err());
        assert!(price(&[(1, 1, 0), (1, 2, 1), (2, 3, 2)]).is_err());
        assert!(price(&[(1, 1, 1), (2, 3, i32::MAX)]).is_err());
    }

    #[test]
    fn refuses_items_outside_the_choice() {
        assert!(price(&[(1, 3, 1), (2, 3, 2)]).is_err());
        assert!(price(&[(1, 1, 1), (2, 1, 2)]).is_err());
        assert!(price(&[(1, 1, 1), (2, 3, 2), (9, 3, 1)]).is_err());
        assert!(price(&[(1, 99, 1), (2, 3, 2)]).is_err());
    }

    #[test]
    fn refuses_sold_out_items() {
        let mut menu = menu();
        menu.get_mut(&3).unwrap().is_available = false;
        assert_eq!(
            price_picks(1590, &choices(), &menu, &picks(&[(1, 1, 1), (2, 3, 2)])),
            Err("Item 3 is sold out".into())
        );
    }

    #[test]
    fn whole_menu_covers_items_without_a_category() {
        let mut any = choice(1, Mode::Categories, 1, true);
        any.whole_menu = true;
        let result = price_picks(500, &[any], &menu(), &picks(&[(1, 5, 1)])).unwrap();
        assert_eq!(result.price, 500);
        assert_eq!(result.picks[0].name, "Item 5");
    }

    #[test]
    fn cleaning_assigns_unique_ids_and_checks_content() {
        let mut list = choices();
        list[0].id = 0;
        list[2].id = 2;
        let ids: HashSet<i64> = clean_choices(list).unwrap().iter().map(|c| c.id).collect();
        assert_eq!(ids.len(), 3);
        assert!(clean_choices(vec![]).is_err());
        assert!(clean_choices(vec![choice(1, Mode::Items, 1, true)]).is_err());
        assert!(clean_choices(vec![choice(1, Mode::Categories, 1, true)]).is_err());
        let mut negative = choices();
        negative[0].items[0].extra = -1;
        assert!(clean_choices(negative).is_err());
    }
}
