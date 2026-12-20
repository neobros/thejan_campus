# Campus API

Run Node 22.22+ from the complete repository. The API imports shared TypeScript files from `../src/api`. Install dependencies in both the project root and `server/`.

```powershell
npm ci
npm run dev
```

Run those commands in `server/`. Run `npm run dev:api` from the project root in another terminal. See [the staff guide](../docs/ADMIN_CMS.md) for account setup, publishing and private storage.

Run `npm test` here to exercise the API with isolated data. After changing the public data types, regenerate the checked-in validation schema with `npm run schema` and rerun the tests.
