# Token Radar — the model (radar-2)

## What the board ranks

Every protocol on the snapshot's watchlist (40 protocols: TVL ≥ $50M, no token recorded) plus
every rankable pre-token protocol below the floor — pre-token, not a centralised exchange and
not a versioned pool. That is 226 rows. Protocols whose token already trades are never ranked;
they are set aside in the Live-token view with their market caps, which is a fact, not a model.

## The formula

```
categoryMultiple = median live mcap/TVL in the protocol's category (≥3 live protocols),
                   else the global median; clamped to [0.05, 1.00]
growthMult       = 1 + clamp(change_7d, -50, 150) / 100 × 0.6
maturityMult     = 0.65 + 0.35 × ln(1 + age_days) / ln(1 + 1095)   (age unknown: 365 days)
chainMult        = 1 + 0.03 × min(chains, 10)
implied_value    = max(1, round(tvl_usd × categoryMultiple × growthMult × maturityMult × chainMult))
```

## Why each term

- **Category multiple.** A token's worth per dollar of TVL is not the same in every category,
  and the snapshot itself says what it is: the live-token protocols already trade, so for each
  category we take the median of their circulating market cap per dollar of TVL. Categories
  with fewer than 3 live protocols fall back to the global median (0.2138 on this snapshot),
  and the clamp keeps one outlier category from setting the board. Market cap here is the
  circulating cap DefiLlama records, not fully diluted value, so the multiple is a
  conservative reading of the market.
- **Growth.** Seven-day TVL change, clamped so one wild week cannot dominate. A growing
  protocol's token is worth more than a shrinking one's at the same TVL.
- **Maturity (log).** Age is the time since DefiLlama first listed the protocol — the best
  record of how long it has run with no token. The curve is concave: the first year without a
  token adds the most pent-up value, later years add less.
- **Reach.** One plus 3% per chain, capped at 10 chains: a protocol live on more chains has
  more surface for users and for a launch.

No protocol name is special-cased anywhere. The dashboard recomputes every row from the same
function (`impliedOf` in `dashboard/app.js`) and shows whether its number matches `board.json`.

## Farm plans

Seven steps per protocol, generated from the protocol's own record:

1. Fresh wallet setup (same for all — the one step that is).
2. The main action, by category (supply / provide liquidity / bridge / stake / margin / vault
   / mint / cover / basis strategy / vote / route), with capital sized by TVL
   ($50 / $100 / $150 / $250) and gas priced by chain (Ethereum ~$6, Bitcoin ~$2, Tron ~$1,
   Solana ~$0.01, every other chain ~$0.30).
3. A second-chain repeat for multi-chain protocols, or a second action type for single-chain
   ones.
4. One qualifying action a week.
5. A hold of 30–60 days, longer for younger protocols.
6. Check the protocol's own points/rewards page before withdrawing; never pay to claim.
7. Keep a farm log and plan the exit before any token launches.

Each step states its cost and its time. Nothing in a plan is a slogan: every number comes from
the protocol's TVL tier, its chains, or its age.
