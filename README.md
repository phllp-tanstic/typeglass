# Typeglass

Typeglass aims to generate typed TypeScript clients and React hooks from
Gno.land realms.

The `@typeglass/core` workspace package discovers public Gno functions and
reads inline strings and signed `int64` values from an Onyx RPC endpoint.

```ts
import { OnyxClient } from "@typeglass/core";

const client = new OnyxClient("https://rpc.onyx.testnets.gno.land:443");
const realm = "gno.land/r/gnoland/wugnot";

const signatures = await client.qfuncs(realm);
const [supply] = await client.qeval(`${realm}.TotalSupply()`);
```

`qeval` returns scalar results in order, with each `int64` represented as a
`bigint`. RPC requests default to a 20-second timeout. Query failures expose an
`OnyxError.kind` for handling by the caller.

[Build and replay the live Onyx smoke](docs/verification/onyx-signatures-and-typed-reads.md#built-core-smoke).
