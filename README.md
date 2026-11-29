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

- Upload with a file picker or drag and drop
- Folders and breadcrumbs; rename, move, delete, download
- Search across all folders; sortable list view and grid view
- Previews for images, video, audio, PDF and text (support depends on the browser)
- Storage usage meter, persistent-storage request, light and dark themes

## Where your files live

- Data belongs to one browser profile on one device, and to one address: `localhost:4200`
  and a deployed copy each have separate storage.
- Clearing site data deletes everything. Private windows do not keep it.
- "Protect my data" asks the browser not to evict data when space is low. It does not
  protect against clearing site data, and it is not a backup.
- Files are not encrypted by the app.

## Not included

Folder upload, multi-select, and bulk export. Keep originals of anything important.

## Layout

    src/app/core/      storage (db.ts has no Angular dependency), helpers, types
    src/app/dialogs/   name, move, delete and preview dialogs
    src/app/app.*      main screen
    src/styles.scss    Material 3 theme

## GitHub Pages

`.github/workflows/deploy.yml` builds and publishes the site on each push to `main`.
First set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
The site address is https://bradleysouciercomputer.github.io/tadfa3/
