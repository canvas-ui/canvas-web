# A2UI renderer checks

Keep the React renderer, web core, Markdown adapter and Zod versions aligned.
The binding test exercises the actual catalog resolver. A passing type check
alone does not verify that a JSON pointer resolves into a value.

- Run `pnpm test` for the binding and unit tests.
- Run `pnpm exec playwright install chromium` if Chromium is missing, then
  `pnpm run test:a2ui` for a 390 by 844 touch viewport. The test starts Vite,
  supplies synthetic media and intercepts the external services and workspace
  requests. No email leaves the browser.
- Run `pnpm run build` to check the production PWA.

The shared schema, examples and agent guide live in canvas-common's
`packages/protocol`. For local integration use `npm run dev:runtime` in
canvas-server with the sibling checkouts present. Publish the protocol
package and update the consuming lockfiles before a standalone release.
