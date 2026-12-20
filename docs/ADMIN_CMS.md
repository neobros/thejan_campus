# Campus staff guide

## Local setup

1. Install Node 22.22 or newer. In the repository root run `npm ci` and `npm --prefix server ci`.
2. Start the API with `npm --prefix server run dev`. In a second terminal run `npm run dev:api`. Visit http://localhost:5173/admin.
3. The development account defaults to `admin` / `admin123` on a new store. Set ADMIN_USERNAME and ADMIN_PASSWORD in server/.env **before** the first start. Changing them later does not reset an existing password. Staff sessions last eight hours and are kept in the browser tab.

Use fictional data only for testing. In HTTP mode, even when using the sample catalogue, the backend persists forms and private uploads. Plain `npm run dev` uses local browser form simulation and reads the development content overlay when available. Use HTTP mode to test stored submissions.

## Catalogue management

Administrators and approvers see two header links. Open **Courses** to search by title or code, filter by category, and browse ten courses at a time. Use **Create course** or **Edit** to open a dedicated page. Edit opens the student-facing course layout. Click the pencil beside a value, change the field and select Done. The page shows your changes locally until you save. Create course uses the same editor. Empty sections have pencil controls and instructions that only staff can see. Enter a title and category to save a draft. Add a qualification and summary before publishing. Add approved dates under Offerings to accept applications.

**Save** stores a private draft in the backend. Return to the course or category to continue editing. **Publish** releases the saved version. Save again after further edits. Publishing does not reactivate a disabled record.

Visibility switches apply immediately. Disabling a category hides every course in it without changing the individual switches. Deleting a course removes it and its draft from management and the public catalogue. Imported courses are retired without modifying the original dataset. Category deletion is unavailable.

## Before launch

- Set NODE_ENV=production on the server. Provide a reviewed CONTENT_FILE matching [PublicContent](../src/api/content.ts), separate live storage, strong ADMIN_PASSWORD and random JWT_SECRET (40+ characters), HTTPS API_URL, SITE_URL and ALLOWED_ORIGIN. Proxy /sitemap.xml and /uploads to the API. Use VITE_API_MODE=http and VITE_API_BASE_URL for the frontend production build. Leave VITE_ADMIN_API blank to inherit the API origin.
- Configure approved DOCUMENT_RULES_JSON by course slug and audience, with required and optional document type arrays. The fallback key is `*:*`. Set DECLARATION_VERSION, DRAFT_LIFETIME_DAYS and approved RECORD_RETENTION_DAYS. Configure CLAMSCAN_PATH to an installed ClamAV scanner. Until scanning succeeds, documents stay quarantined and cannot be downloaded. Verify scanning before accepting real data.
- Configure SMTP or Resend, MAIL_FROM, MAIL_TO and topic addresses such as MAIL_TO_FEES. Enable MAIL_ENABLED only in an isolated, verified environment. Queued jobs include previous submissions in the same database. Monitor failures through the protected admissions API. The legacy email attachment endpoint has been retired.
- Back up the JSON store under DATA_DIR or the configured Mongo database, public UPLOAD_DIR and private SQLite database under PRIVATE_DIR separately. Use a single API process with the JSON store. Keep storage outside web roots. Test recovery before launch.
- Review all public text, legal declarations, branding, media permissions, dates and fees. Perform accessibility and operational checks in [the acceptance checklist](specification.md). Production deployment and client approval are separate steps.

## Course PDFs

On Create course or Edit, use the Downloads pencil or Course guide PDF beside the study card. Upload a PDF up to 10 MB, or use Replace PDF on an existing guide. Set its title, description and language. Choose Done, Save, then Publish. Replacements apply only to that course. Removing a file and publishing withdraws its link.

Back up DATA_DIR/course-pdfs alongside the catalogue database, including with MongoDB. Files are stored there immediately. Cancelled uploads and prior versions remain on disk for manual cleanup. Public access requires a current, visible course link. File checks cover signatures and common active content, not antivirus scanning. Use approved public documents only.
