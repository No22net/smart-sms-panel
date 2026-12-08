# simulator - estimate before you send

`POST /simulate { audience, segments, costPerSegment, avgDiscount, avgOrderValue, redeemRate, incrementalShare, margin? }` -> SMS cost, discount cost, redemptions, incremental vs subsidised revenue, net effect and the break-even incremental share.
Use a past campaign's redemption rate and (if you ran a holdout) its measured incremental share. With no history, show the numbers as an *assumption*, never as a forecast.
