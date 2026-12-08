# WooCommerce / WordPress recipe (port guide - not CI-tested in this repo)

Same two options as `recipes/laravel/README.md` (sidecar Node service, or a native PHP port that passes `vectors/`). WordPress-specific mapping of the 4 hooks:

| Hook | WordPress / WooCommerce |
|---|---|
| `onVisit` | `wp` / `template_redirect` action for front-end requests (skip admin, REST, AJAX, logged-in admins) |
| `onCouponApply` | validate through Woo's coupon validation filter (`woocommerce_coupon_is_valid`) and compute the amount with the engine; never trust a browser-side check |
| `onOrder` | `woocommerce_payment_complete` (paid), `woocommerce_order_status_failed` / `_cancelled` / `_refunded` |
| `onCartChanged` | `woocommerce_cart_updated` for logged-in customers |
Cron: replace WP-Cron's visit-driven schedule with a real system cron calling `wp-cron.php` or your `/_cron` every minute (WP-Cron only fires on traffic, so minute-level sending would be unreliable).
Admin: add a menu page with `add_menu_page` and render the module pages from `modules/*/ui.json` (or link to the Node sidecar's admin UI). Gate with `current_user_can('manage_woocommerce')`.
Hook names above are standard WooCommerce hooks; confirm them against the WooCommerce version you run.
