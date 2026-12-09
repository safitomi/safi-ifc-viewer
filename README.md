# SAFI IFC nézegető

Böngészőben futó IFC modellnézegető. **Az IFC fájlok nem kerülnek feltöltésre**: a program
a felhasználó gépén, a böngészőben dolgozza fel őket, és az oldal bezárásával minden adat törlődik.

## Funkciók (0.1)

- IFC megnyitása gombbal vagy fájl ráhúzásával (IFC2x3, IFC4, IFC4x3), több modell egyszerre
- 3D navigáció: forgatás, mozgatás, nagyítás, perspektív / párhuzamos vetítés, teljes nézet
- Elemre kattintva tulajdonságok: alapadatok, szint, típus, anyagok, tulajdonságcsoportok (Pset), mennyiségek
- Szintek és kategóriák ki/be kapcsolása, „csak ezt mutasd”, elemek elrejtése (H billentyű)
- Telefonon és tableten is használható
- **Megosztás csak megtekintésre**: link a megrendelőnek (jelszó, lejárat, visszavonás). IFC fájl nem kerül fel,
  csak a megjelenítéshez szükséges adatok; a megrendelő nem tud megnyitni, menteni vagy letölteni semmit.

## Fejlesztés

```bash
npm install
npm run dev      # helyi fejlesztői szerver
npm run build    # éles build a dist/ mappába
```

A `scripts/copy-vendor.mjs` a web-ifc WASM fájlt és a fragments workert a `public/vendor` mappába másolja,
így az oldal futás közben semmit nem tölt le külső CDN-ről.

## Közzététel

Minden `main` ágra küldött módosítás után a GitHub Actions automatikusan buildeli és kiteszi
az oldalt (`.github/workflows/deploy.yml`):

- **Cloudflare** (`wrangler.jsonc`, `worker/`): a teljes alkalmazás a megosztással együtt. A Worker szolgálja ki
  az oldalt és a `/api/*` megosztási végpontokat, a megosztott nézeteket egy R2 tároló (`safi-ifc-shares`) őrzi.
  Szükséges GitHub titkok: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SHARE_ADMIN_KEY`
  (ez utóbbi a megosztási kulcs, amit a Megosztás ablakban kell megadni).
- **GitHub Pages**: ugyanaz az alkalmazás megosztás nélkül.

Helyi fejlesztés a megosztással: `npm run build && npx wrangler dev` (a kulcs a `.dev.vars` fájlban:
`SHARE_ADMIN_KEY=...`).

## Technológia

- [That Open Engine](https://github.com/ThatOpen/engine_components) (`@thatopen/components`, `@thatopen/fragments`)
- [web-ifc](https://github.com/ThatOpen/engine_web-ifc) (IFC beolvasás WebAssemblyvel)
- [three.js](https://threejs.org/), Vite, TypeScript

## Lehetséges következő lépések

Saját domain, metszősíkok, méretezés, alaprajz nézet, BCF hibajegyek, bejelentkezés és felhős tárolás.
