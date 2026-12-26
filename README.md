# Tidepool

A soft, simple Minecraft launcher for Windows.

- `npm install`, then `npm start` to run it, `npm test` to check it, `npm run build` to make the Windows installer in `dist/`.
- `src/core` does the work: `minecraft.js` (versions, files, Java), `loaders.js` (Fabric, Quilt, NeoForge, Forge), `modrinth.js`, `installs.js`, `packs.js` (.mrpack), `official.js` (plays through the Minecraft Launcher), `account.js` (Microsoft sign-in), `service.js` (everything the window can call).
- `src/ui` is the window. `liquid.js` and `liquid.css` come straight from the Soft Liquid style reference. Keep them unchanged and put app styles in `app.css`.
- Player data lives in `%APPDATA%\Tidepool`: `installs` has one folder per instance, `game` has shared Minecraft files.
- To send out an update, raise `version` in `package.json` and push to `main`. GitHub builds it on Windows, checks it, and publishes it. Installed copies pick it up by themselves.
