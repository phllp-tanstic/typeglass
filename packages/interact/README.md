# Typeglass Interact

Interact is a read-only browser app for the deployed Typeglass catalog and
manifest registry on Onyx. It lists catalog entries via the realm's opaque
cursor, shows live public functions for the selected realm, and displays
published metadata after checking the exact package is live on the same RPC.

From the repository root in PowerShell with the pinned Node and pnpm versions:

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @typeglass/interact preview
```

Open the URL printed by Vite for the landing page. Choose **Explore live realms**
to open Interact at `/interact/`. The catalog realm shows its publisher and function
metadata. Select **Load more realms** to see wugnot after the precision
verification entry. Select an entry or enter a full realm path to see its public
functions. The name filter narrows the displayed signatures. Named
namespaces such as wugnot have no manifest in this address-based registry.

The static build is in `packages/interact/dist`, with separate HTML entry
points for the landing page and explorer. The browser uses the official Onyx
RPC by default. Tavern Tab retries a read-only operation once through Cumulo
at `https://gno.rpc.testnet.cumulo.me/` after a connection failure, timeout,
or HTTP 502, 503, or 504. A retry of a structured read starts a fresh commit
check on the fallback endpoint. The interface does not require a wallet or
submit transactions.
