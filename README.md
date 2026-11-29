# Local Drive

A file storage website built with Angular 22 and Angular Material. Files are kept in your
browser's IndexedDB. There is no server or account, and nothing is uploaded.

## Run it

Needs a recent Node.js release supported by Angular 22 (see https://angular.dev/reference/versions)
and an internet connection for the first install.

    npm install
    npm start          # then open http://localhost:4200

`npm run build` writes a static site to `dist/local-drive/browser/`. Serve it from a web
server (opening index.html directly from disk will not work).

## Features

- Upload files or whole folders, with the pickers or drag and drop
- Folders and breadcrumbs; the browser's Back and Forward buttons work
- Select several items to download, star, move or delete them together
- Download folders or selections as a ZIP (uncompressed, under 4 GB)
- Starred items, search across all folders, sorting, list and grid views, image thumbnails
- Previews for images, video, audio, PDF and text (support depends on the browser)
- Storage usage meter, persistent-storage request
- Light and dark themes, following the device setting until you choose
- Keyboard: `/` searches, `Esc` clears the selection, `Delete` deletes it

## Where your files live

- Data belongs to one browser profile on one device, and to one address: `localhost:4200`
  and a deployed copy each have separate storage.
- Clearing site data deletes everything. Private windows do not keep it.
- "Protect my data" asks the browser not to evict data when space is low. It does not
  protect against clearing site data, and it is not a backup.
- Files are not encrypted by the app.

## Not included

Sync between devices, sharing and encryption. Keep originals of anything important.

## Layout

    src/app/core/      storage (db.ts has no Angular dependency), helpers, types
    src/app/dialogs/   name, move, delete and preview dialogs
    src/app/app.*      main screen
    src/styles.scss    Material 3 theme

## GitHub Pages

`.github/workflows/deploy.yml` builds and publishes the site on each push to `main`.
First set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
The site address is https://bradleysouciercomputer.github.io/tadfa3/
