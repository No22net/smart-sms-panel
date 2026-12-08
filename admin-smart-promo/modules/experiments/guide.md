# experiments - holdout and A/B

Set `holdoutPercent` (0-50) and/or `variants` + `templates` on a campaign. Assignment is a deterministic hash of (campaign, customer): nothing random is stored. Holdout members get **no SMS and no code**; they are recorded with status `holdout`.

The report shows uplift = treated conversion minus holdout conversion (percentage points) with a 95 % interval, and says plainly when there are too few orders to conclude. Without a holdout, redemption alone overstates the effect: people who would have bought anyway use the code too.

Needs `host.ordersBetween` so conversion can be measured. Variants compare redemption rate per variant.
