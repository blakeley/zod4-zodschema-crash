# `zod$` actions crash with zod 4: `TypeError: Right-hand side of 'instanceof' is not an object`

Every `zod$`-validated `routeAction$` / `globalAction$` returns a **500** when
`@qwik.dev/router`'s `zod` import resolves to **zod 4**.

## Versions

| Package | Version |
| --- | --- |
| `@qwik.dev/router` | `2.0.0-beta.38` |
| `@qwik.dev/core` | `2.0.0-beta.38` |
| `zod` (app dependency, hoisted) | `4.4.3` |
| `vite` | `6.4.3` |
| node | v22 / bun 1.2.17, macOS |

## Cause

`node_modules/@qwik.dev/router/lib/index.qwik.mjs`, in `zodQrl(...).validate`:

```js
const schema = await qrl.resolve().then((obj) => {
  if (typeof obj === "function") {
    obj = obj(z, ev);
  }
  if (obj instanceof z.Schema) {   // <-- z.Schema is undefined in zod 4
    return obj;
  } else {
    return z.object(obj);
  }
});
```

`z.Schema` was a zod 3 alias that **was removed in zod 4**. `z.ZodType` exists in
**both** zod 3 and zod 4, so `obj instanceof z.ZodType` is a drop-in fix.

Sanity control:

```
$ node -e "const z=require('zod'); console.log('Schema' in z, 'ZodType' in z)"
false true
```

## Why the router ends up on zod 4 (hoisting)

`@qwik.dev/router` declares its own `zod@3` dependency, but package managers hoist.
When the app itself depends on `zod@^4`, zod 4 lands at `node_modules/zod` and, in
many layouts (pnpm/npm/bun workspaces, dedupe, single-hoisted node_modules), the
router's bare `import ... from "zod"` resolves to the **app's** zod 4.

This was first hit in a real-world bun workspace where the app also depends on
zod 4: there bun produced **no** nested zod 3 copy for the router, so the router
resolved zod 4 and every `zod$` action 500'd on its own.

In this standalone single-package repro, bun 1.2.17 *did* nest a private
`zod@3.25.76` under `node_modules/@qwik.dev/router/node_modules/zod`. To get the
hoisted layout that workspaces produce, delete only that nested copy after install:

```bash
bun install
node -e "console.log(require('zod/package.json').version)"    # 4.4.3
rm -rf node_modules/@qwik.dev/router/node_modules/zod         # only if bun nested one
```

Depending on your package manager's hoisting you may not need this step.

Note: `src/routes/index.tsx` imports `z` **from `@qwik.dev/router`** (the router
re-exports its own zod), so the schema and the `instanceof` check use the *same*
zod module. The crash is purely that `z.Schema` is `undefined` in zod 4 — it is not
a dual-zod-instance problem.

## Reproduce

```bash
bun install
rm -rf node_modules/@qwik.dev/router/node_modules/zod   # see hoisting note above
bun run dev                                             # http://localhost:5805
```

1. Page renders:

```
$ curl -s -o /dev/null -w '%{http_code}\n' http://localhost:5805/
200
```

2. Find the action id (the `Form` renders `?qaction=<id>`):

```
$ curl -sL http://localhost:5805/ | grep -oE 'qaction[^ ]{0,20}' | head -1
qaction=z7zDIFm52Ek"
```

3. Submit it (the `Origin` header is required, otherwise the router's CSRF check
   returns 403 before validation runs):

```
$ curl -s -o /dev/null -w '%{http_code}\n' \
    -X POST "http://localhost:5805/?qaction=z7zDIFm52Ek" \
    -H 'Content-Type: application/x-www-form-urlencoded' \
    -H 'Origin: http://localhost:5805' \
    --data 'msg=hi'
500
```

## Expected vs actual

**Expected:** `200`, with the action result `{ ok: true, data: { msg: "hi" } }`.

**Actual:** `500`, and the dev server logs:

```
TypeError: Right-hand side of 'instanceof' is not an object
    at eval (.../node_modules/@qwik.dev/router/lib/index.qwik.mjs:1259:25)
    at async Object.validate (.../node_modules/@qwik.dev/router/lib/index.qwik.mjs:1257:28)
    at async measure2 (.../lib/chunks/user-response.mjs:1689:14)
    at async runValidators2 (.../lib/chunks/user-response.mjs:1461:24)
```

## Fix verified

Patching the installed router in place:

```bash
sed -i '' 's/obj instanceof z\.Schema/obj instanceof z.ZodType/' \
  node_modules/@qwik.dev/router/lib/index.qwik.mjs
rm -rf node_modules/.vite && bun run dev
```

the same POST now returns **200** with the serialized result containing
`"ok"` and `[0,"msg",0,"hi"]`.

(The checked-in repro leaves `node_modules` unpatched so it fails out of the box.)

## Impact

This bites any pnpm / bun / npm layout where the router's `zod` resolves to an app's
zod 4 — a single-line change (`z.Schema` → `z.ZodType`) makes the check work under
both zod majors.
