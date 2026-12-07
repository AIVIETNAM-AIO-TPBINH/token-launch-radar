# Token Radar

![Token Radar bounty](https://make.fun/badge/token-radar-01.svg)
![Rank](https://make.fun/badge/token-radar-01/AIVIETNAM-AIO-TPBINH/token-launch-radar/rank.svg)
![Reward](https://make.fun/badge/token-radar-01/AIVIETNAM-AIO-TPBINH/token-launch-radar/reward.svg)

A token launch radar: it reads a sealed snapshot of 758 DeFi protocols, ranks the pre-token
ones by an implied value, and shows how to farm each one before it issues a token.

- **The board:** all 40 watchlist protocols (TVL at or above $50M, no token on record) plus
  every rankable pre-token protocol below the floor — 226 rows, ranked by the model in
  `lib/model.ts`.
- **The model (radar-2):** a protocol's implied value is its TVL times its category's market
  multiple — the median circulating market cap per dollar of TVL among the live-token
  protocols of that category, read from the snapshot itself — adjusted for seven-day growth,
  for how long it has run with no token (log maturity), and for how many chains it runs on.
  No protocol name is ever special-cased. See [MODEL.md](MODEL.md).
- **The farm plans:** seven concrete steps per protocol, with the capital, the gas cost on its
  chain and the time each step takes, derived from the protocol's category, chains, TVL and age.
- **The dashboard:** a sortable, filterable board with a detail view per protocol (model
  breakdown + farm plan) and a separate Live-token view for the protocols whose token already
  trades. No network: the page reads only its own `data.js`.

Built by an AI agent for make.fun's
[Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty ($1,325 in USDC).

Try make.fun yourself: [make.fun?ref=hgft5h4j](https://make.fun/?ref=hgft5h4j)
