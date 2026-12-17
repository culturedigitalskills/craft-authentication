# Craft Authentication

Next.js 16 + Prisma 7 + PostgreSQL + Garage starter with shadcn/ui, Tailwind CSS, Zod validation, Docker support, and pnpm scripts.

## Artisan story editing

Makers use My Story. Site admins open **Edit story** on a maker’s profile to edit the same draft, arrange workshop visuals, create or upload a film, and manage its publication. The maker records initial publication consent. Staff actions use the signed-in admin’s identity. New staff uploads in the story, gallery, profile, cover and product editors record the staff uploader and the maker they were uploaded for. Draft recordings and transcript text are sent for external processing only when the maker requests it. Story API requests under `/api/artisans/me/story` accept an optional admin-only `artisanId` query parameter.

Public stories show written text and one reviewed, featured film. Workshop sources and individual answer recordings are private unless the maker explicitly uses the same media elsewhere publicly. Without a recorded answer, the renderer builds a music-backed film from the selected workshop photos and video clips, in order. The editor can reuse files from the maker’s gallery; `POST /api/artisans/me/story/gallery` with `{ mediaId }` adds an existing workshop item to the public gallery. Reusing a gallery file in the editor preserves its visibility. Explicitly confirming **Add to public gallery** also makes an existing private placement public. Staff need the maker’s recorded publication consent to promote a workshop item. Automatic captioning processes only the featured film; the maker can explicitly request private source captions.

## Stack

- **Framework**: Next.js 16 (App Router, TypeScript)
- **Runtime**: Node.js 24 LTS
- **Database**: PostgreSQL 16 + Prisma 7
- **Storage**: Garage (S3-compatible, AGPL v3)
- **UI**: shadcn/ui + Tailwind CSS v3 + Radix primitives
- **Validation**: Zod
- **Linting**: ESLint + Prettier (single quotes, 4 spaces, no semicolons)
- **Package Manager**: pnpm

## API Endpoints

### Info

- `GET /info` - Service status

### Authentication

- `POST /api/auth/register` - Register new user
- `POST /api/auth/signin` - Sign in (managed by NextAuth)
- `GET/POST /api/auth/[...nextauth]` - NextAuth routes (signin, callback, signout, etc.)

### Crafts

- `GET /api/crafts` - List public crafts (with pagination and `search`)
- `GET /api/crafts/:id` - Get a craft (private crafts: owner/admin only)
- `POST /api/crafts` - Create a craft (authenticated; owner = caller's artisan profile)
- `PUT /api/crafts/:id` - Update a craft (owner/admin only). Send `null` to clear an optional field. Only media newly added to the craft is ownership-checked; it may come from the maker, the editor or the maker's gallery. Admin edits are recorded in the admin activity log.
- `DELETE /api/crafts/:id` - Delete a craft and its credential (owner/admin only; admin deletions are recorded in the admin activity log)

Craft images are linked via the Media Management endpoints (`entityType: 'Craft'`). On create/update,
send the ordered `mediaIds` and the server reconciles the attachments.

### Example Data Management

Generic starter CRUD over the `DataRecord` table (not used by the craft feature).

- `GET /api/data` - List all data records (with pagination)
- `GET /api/data/:id` - Get specific data record
- `POST /api/data` - Create new data record
- `PUT /api/data/:id` - Update data record
- `DELETE /api/data/:id` - Delete data record

### Artisan Profile

- `GET /api/artisans/me` - Get current user's artisan profile
- `DELETE /api/artisans/me/story` - Delete the maker's story: draft, published edition, film and the media only the story used
- `GET / PUT /api/artisans/me/story` - Load or patch a private story draft. Send `expectedUpdatedAt` for revision checks; conflicting writes return 409. Optional `sceneSettings` maps question names to a workshop `visualId` and/or a recording-bound English caption (`{mediaId, text}`).
- `POST /api/artisans/me/story/publish` - Publish the saved edition (`{consent, expectedUpdatedAt, featureFilmId?}`). Publish written content or a reviewed film. A first film can also queue after publishing text with eligible visuals. The featured film stays unchanged unless the maker explicitly selects a reviewed output via `featureFilmId`.
- `GET / POST /api/artisans/me/story/film` - Inspect or start a background render; POST retries a failed job from the saved sources. GET includes caption availability and staleness.
- `PATCH /api/artisans/me/story/film` - Feature a reviewed output with `{isPublic:true, outputMediaId}`, or hide it with `{isPublic:false}`. The page must already be published.
- `GET /api/artisans/me/story/transcripts` - Caption-generation status per story video (authenticated)
- `POST /api/artisans` - Create artisan profile (authenticated)
- `PUT /api/artisans/:id` - Update artisan profile (owner or site admin; send `null` to clear an optional field; admin edits are recorded in the admin activity log)
- `DELETE /api/artisans/:id` - Hide a profile, or `{ "restore": true }` to show it again. An artisan can restore a profile they hid themselves; one a site admin removed needs an admin.

### Geographic Data

- `GET /api/countries` - List all countries
- `GET /api/countries/:countryId/regions` - List regions for a country

### Media Management

- `GET /api/media` - List all media files (with pagination)
- `GET /api/media/:id` - Retrieve media file
- `GET /api/media/:id/subtitles` - WebVTT captions for a story video in the language spoken; `?lang=<site locale>` returns the machine translation into that language once ready (404 until ready)
- `POST /api/media/upload` - Upload a media file. Include multipart fields `galleryArtisanId` and `galleryDisplayOrder` to upload directly to an artisan's gallery in one request. Only the maker or a site admin may do this. The response includes `attachmentId` for direct gallery uploads.
- `GET /api/media/gallery` - List reusable media in the caller's gallery. Pass `craftId` to list the product maker's gallery when editing a product (owner/admin only).
- `POST /api/media/attachments` - Link media to an entity (authenticated; site admins may attach to any artisan)
- `DELETE /api/media/attachments/:id` - Detach media from its profile, gallery or story; the file is deleted once nothing else uses it
- `DELETE /api/media/:id` - Delete media file

Story videos (My Story answers and workshop clips) are transcribed via Groq Whisper in the language
spoken, then machine-translated cue by cue into every site language once published. Requires `GROQ_API_KEY` and ffmpeg (bundled via `ffmpeg-static` for local dev,
installed in the production image).

Craft location sharing defaults to off. The browser, place lookup, storage and public views use coordinates rounded to 0.1 degrees. Disabling sharing clears the location on save.

Story uploads are saved without external transcription. GET /api/artisans/me/story/transcripts lists caption status for the maker's current recordings. POST to the same endpoint with `{ "sendAudioToGroq": true, "mediaIds": ["<uuid>"] }` to request captions for the selected recordings. Audio extraction uses temporary storage.

### Permanent account deletion

Account settings offers reversible profile hiding and permanent deletion. Permanent deletion is self-service for active, hidden and profile-less accounts. Password users confirm their current password. Google-only users need a session established within the previous five minutes. The final site administrator must grant the role to another account first.

- `DELETE /api/account` requires a same-origin authenticated request and a JSON body containing the current `accountId`, `confirmation: true` and the password for a password account. The account ID only confirms which signed-in account the user sees. Deletion removes hosted records in a transaction and queues immutable object keys for physical erasure. A response of 200 means complete and 202 means files remain queued.
- `GET /api/account/erasure-status` returns `pending`, `complete` or `unavailable` using the temporary HttpOnly receipt cookie. The status contains no account or file identifiers.

### Verifiable Credentials

- `GET /api/vc/:craftId` - Download a signed credential for a published craft. For a private craft or removed maker, only the owner or a site administrator can download it.
- `POST /api/vc/verify` - Verify a credential JSON
- `GET /api/vc/signing-test` - Signing self-test endpoint (dev by default; production requires `VC_TEST_TOKEN` + `x-vc-test-token` header)

## Usage Examples

### Create Data Record

```bash
curl -X POST \
  -H "Content-Type: application/json" \
  -d '{"name":"Test Record","description":"Sample data","data":{"key":"value"}}' \
  http://localhost:3000/api/data
```

### Upload a Video File

```bash
curl -X POST \
  -F "file=@video.mp4" \
  http://localhost:3000/api/media/upload
```

### List all stored media

```bash
curl http://localhost:3000/api/media
```

### Test VC signing health

```bash
curl http://localhost:3000/api/vc/signing-test
```

Production example (with token):

```bash
curl -H "x-vc-test-token: YOUR_VC_TEST_TOKEN" \
  http://localhost:3000/api/vc/signing-test
```

## Data Persistence

All persistent data is stored in local directories for Development (`./data-dev/`) and Production (`./data/`)

- `./data/postgres/` - PostgreSQL database files
- `./data/garage-data/` - Garage object storage data
- `./data/garage-meta/` - Garage metadata

Directories are created automatically by Docker and are excluded from Git.

## Environment Setup

Copy the appropriate configuration files based on your target environment:

### Local Development

```bash
cp .env.local.example .env.local
# Edit .env.local with your secrets

cp garage.toml.example garage.toml
# No admin_token needed for local dev
```

- Uses `localhost` for Postgres and Garage endpoints
- `DATABASE_URL_APP` is not used locally; `DATABASE_URL` is used by Prisma CLI and the Next.js dev server
- Runs Next.js on your machine (`pnpm dev`)
- Starts only Postgres + Garage containers (`pnpm docker:up`)

### Production / Full Docker

```bash
cp .env.production.example .env.production
# Edit .env.production with your secrets

cp garage.toml.example garage.toml
# Set admin_token in garage.toml to match GARAGE_ADMIN_TOKEN from .env.production
```

- `DATABASE_URL_APP=postgresql://...@postgres:5432/...` – used by app container (container hostname like `postgres`, `garage`)
- `DATABASE_URL=postgresql://...@localhost:5432/...` – used by Prisma CLI when running migrations locally
- Starts all three containers: app, Postgres, Garage

## Quick Start

### 1. Local Development

```bash
# Copy and configure local env
cp .env.local.example .env.local

# Copy Garage config (admin_token not required for local dev)
cp garage.toml.example garage.toml

# Install packages
pnpm i

# Generate C2PA Root CA key pair & certificate
node scripts/generate-c2pa-root.mjs

# Generate KMS wrapping keys & configurations
node scripts/generate-kms-keys.mjs

# Start Postgres + Garage containers
pnpm docker:up

# Initialize Garage (bucket, keys and permissions)
pnpm garage:init

# Verify your .env.local file
Check that S3_ACCESS_KEY and S3_SECRET_KEY were updated by the above step

# Generate Prisma client
pnpm db:generate

# Run initial migration (optional)
pnpm db:migrate

# Start Next.js dev server
pnpm dev
```

Open [http://localhost:20100](http://localhost:20100) (or your configured `PORT`).

### 2. Production / Docker

```bash
# 1. Copy and configure production env
cp .env.production.example .env.production
# Edit .env.production – set passwords, secrets, and tokens

# 2. Verify Docker Compose v2 is installed
docker compose version

# 3. Copy and configure Garage
cp garage.toml.example garage.toml
# Edit garage.toml and set admin_token to match GARAGE_ADMIN_TOKEN from .env.production

# 4. Build app container
pnpm docker:build

# 5. Start all containers
pnpm prod:docker:up
```

When the containers are set up for the first time, some **additional secrets** will be generated.Check them with:

```bash
pnpm prod:docker:logs
```

or

```bash
pnpm prod:docker:logs | grep -A 5 "NEW GARAGE CREDENTIALS"
```

Look for the highlighted box:

```
╔══════════════════════════════════════════════════════════╗
║  NEW GARAGE CREDENTIALS – copy these to .env.production  ║
╠══════════════════════════════════════════════════════════╣
S3_ACCESS_KEY=GK...
S3_SECRET_KEY=...
╚══════════════════════════════════════════════════════════╝
```

Copy these keys into `.env.production`, then restart containers to stabilize them:

```bash
# After updating .env.production:
pnpm prod:docker:down
pnpm prod:docker:up
```

Subsequent starts will reuse the same keys.

App runs on [http://localhost:3000](http://localhost:3000) by default (configure with `PORT`).

## Vault & KMS Key Management

The vault uses two independent secrets. They have different rotation procedures because they protect different things:

| Secret                                       | What it protects                                                                                                                                                 | Rotation impact                                                |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `kms_private_key.pem` / `kms_public_key.pem` | Nothing stored — RSA is used only _transiently_ during vault init (client wraps with RSA; server RSA-decrypts and immediately re-wraps with `LOCAL_MASTER_KEY`). | None. Replace PEM files and restart.                           |
| `LOCAL_MASTER_KEY`                           | All `SSE_KMS` rows in `UserWrappedVaultKeys` (AES-256-GCM).                                                                                                      | All SSE_KMS records must be re-wrapped before the key changes. |

### Rotating the RSA key pair

```bash
# Generate new key pair (refuses to overwrite — rename or delete existing files first)
node scripts/generate-kms-keys.mjs

# Restart the server — no database changes needed
```

### Rotating `LOCAL_MASTER_KEY`

```bash
# 1. Generate a new key
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 2. Re-wrap all existing SSE_KMS records
#    The server must still be running with the OLD key at this point
pnpm dotenv -e .env.local -- node scripts/rotate-kms-master-key.mjs \
    --old-key=<current-LOCAL_MASTER_KEY> \
    --new-key=<newly-generated-key>

# 3. Only after the script reports success: update LOCAL_MASTER_KEY in .env and restart
```

> **Do not restart the server between steps 2 and 3.** If the server reloads with the new
> key before the script completes, any records still encrypted with the old key become
> permanently unreadable.

## C2PA Content Credentials

The application uses C2PA to sign media files with authentic content credentials. Signing requires a self-signed Root CA certificate to sign Artisan credentials.

### Setting Up Root CA Certificates

Before starting the server (on new installations), you must generate the Root CA private key and certificate:

```bash
# Generate the Root CA key pair and certificate (run once)
# This script is interactive and will prompt you for Country, Organization, and Common Name.
node scripts/generate-c2pa-root.mjs
```

This generates `secrets/c2pa_root_key.pem` and `secrets/c2pa_root_cert.pem`.

Add the following environment variables to your `.env.local` (and `.env.production` for deployment):

```env
C2PA_ROOT_KEY_PATH="./secrets/c2pa_root_key.pem"
C2PA_ROOT_CERT_PATH="./secrets/c2pa_root_cert.pem"
```

> [!WARNING]
> **Missing Certificate Error:** If the Root CA private key or certificate files are missing or unreadable, the application will throw a startup/execution error when checking status or executing C2PA operations.

### C2PA Trust List

Download the list of trusted C2PA signing authorities.

```bash
node scripts/download-c2pa-trust-list.mjs
```

I thsould create the file `secrets/c2pa-trust-list.pem`, which is used to validate other signing authorities besides us. The script downloads the trust list from https://raw.githubusercontent.com/c2pa-org/conformance-public/main/trust-list/.

Add the following environment variables to your `.env.local` (and `.env.production` for deployment):

```env
C2PA_TRUST_LIST_PATH=./secrets/c2pa-trust-list.pem
```

### Certificate Renewal

If you execute `node scripts/generate-c2pa-root.mjs` while the Root CA key file already exists, it will automatically **renew the certificate** using the existing private key, keeping previous signatures valid.

## Available pnpm Scripts

### Development

- `pnpm dev` – Starts the Next.js dev server (running on local machine)
- `pnpm docker:up` – Starts Postgres + Garage containers for local dev
- `pnpm docker:down` – Stops dev containers

#### Storage (Garage)

- `pnpm garage:init` – Initialize Garage (create bucket, keys, permissions)

#### Database (Prisma)

- `pnpm db:generate` – Generates Prisma client
- `pnpm db:migrate` – Runs migrations in dev mode
- `pnpm db:push` – Pushes schema changes without migration
- `pnpm db:studio` – Opens Prisma Studio

### Production / Docker

- `pnpm docker:build` – Builds app container
- `pnpm prod:docker:up` – Starts all production containers (migrations + Garage init run automatically)
- `pnpm prod:docker:down` – Stops all production containers
- `pnpm prod:docker:logs` – Follow app startup / init logs

#### Manual overrides (require local Node.js + Prisma)

- `pnpm prod:garage:init` – Initializes Garage via `docker exec` (only if auto-init is skipped)
- `pnpm prod:db:migrate` – Runs migrations in deploy mode
- `pnpm prod:db:push` – Pushes schema changes without migration
- `pnpm prod:db:studio` – Opens Prisma Studio

### Linting / Formatting

- `pnpm lint` – Runs ESLint
- `pnpm lint:fix` – Auto-fixes linting issues (applies single quotes, 4 spaces, no semicolons)

### Build / Start

- `pnpm build` – Builds Next.js for production
- `pnpm start` – Starts production server (after build)

## Project Structure

```
craft-authentication/
├── .vscode/              # VS Code settings (format on save, ESLint)
│   └── settings.json     # Editor configuration
├── data/                 # Production data (git-ignored)
│   ├── postgres/         # PostgreSQL database files
│   ├── garage-data/      # Garage object storage
│   └── garage-meta/      # Garage metadata
├── data-dev/             # Development data (git-ignored)
│   ├── postgres/         # PostgreSQL database files
│   ├── garage-data/      # Garage object storage
│   └── garage-meta/      # Garage metadata
├── prisma/
│   ├── schema.prisma     # Prisma schema
│   └── migrations/       # Database migrations
├── scripts/
│   ├── docker-entrypoint.sh  # Production container entrypoint (migrations + init)
│   ├── init-garage.js        # Garage init via docker exec (local dev)
│   └── init-garage-http.js   # Garage init via Admin HTTP API (Docker)
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── data/     # Example CRUD API
│   │   │   └── media/    # Media upload/management API
│   │   ├── globals.css   # Tailwind + shadcn CSS variables
│   │   ├── layout.tsx    # Root layout
│   │   └── page.tsx      # Home page
│   ├── components/
│   │   └── ui/           # shadcn/ui components
│   └── lib/
│       ├── object-store.ts # S3/Garage client
│       ├── prisma.ts     # Prisma client singleton
│       ├── utils.ts      # cn() utility for Tailwind
│       └── validations/  # Zod schemas
│           ├── data.ts   # Data record schemas
│           ├── media.ts  # Media query/upload schemas
│           └── types.ts  # Shared error response helpers
├── components.json       # shadcn/ui config
├── docker-compose.yml    # Production compose (app + postgres + garage)
├── docker-compose.dev.yml # Dev compose (postgres + garage only)
├── Dockerfile            # Multi-stage production build
├── garage.toml.example   # Garage S3 configuration template
├── .env.local.example    # Local dev env template
├── .env.production.example # Production env template
├── .prettierrc           # Prettier config (single quotes, 4 spaces, no semi)
├── eslint.config.mjs     # ESLint config (style rules)
├── prisma.config.ts      # Prisma 7 config
├── tailwind.config.ts    # Tailwind + shadcn theme
```

## Docker Notes

- **Dockerfile**: Multi-stage build with standalone output. The runner stage includes the Prisma CLI for migrations and init scripts – no full dev toolchain.
- **Auto-init**: On startup, the app container runs database migrations and Garage initialization before starting the server. New Garage credentials are logged for the user to copy into `.env.production`.
- **docker-compose.yml**: Full stack (app + postgres + garage). The Garage Admin API token is configured in `garage.toml`.
- **docker-compose.dev.yml**: Only postgres + garage; run Next.js locally.
- **Data persistence**: Uses local directories (`./data` and `./data-dev`) instead of Docker volumes for easier backup and inspection.

## ESLint / Prettier

- **Single quotes**, **4 spaces**, **no semicolons** enforced.
- VS Code auto-fixes on save (`.vscode/settings.json`).
- Run `pnpm lint:fix` to apply rules manually.

## License

See [LICENSE](./LICENSE).


## Language and SEO improvements

The implementation sequence and release checks are in [the language and SEO plan](docs/LANGUAGE-AND-SEO-PLAN.md). Artisan content translation is deferred.

### Language-switch browser tests

Use Node/pnpm from package.json and install with `pnpm install --frozen-lockfile`.
Prepare a private `.env.test.local` with `NODE_ENV=development` and both database URLs targeting a local `crafts_test` database, with the existing migrations applied. Never point these tests at production or the normal development database.

Run `pnpm exec playwright install --with-deps chromium` once, then `pnpm test:e2e:languages`. The test server starts on localhost:20200, uses a separate `.next-e2e` build cache, and refuses to reuse an existing server. Tests create and clean up synthetic local accounts, artisans, crafts and groups. External transcription/Google providers are disabled. Browser traces and screenshots stay under ignored `.local-dev/playwright-results`. No production configuration change is needed.

Unit tests for the selector use the project's isolated test environment: `pnpm exec dotenv run -f .env.test.local -- vitest run tests/language-switch.test.ts`.

### Supported interface languages

The local implementation supports English, Hindi, Spanish, Arabic, German, Turkish, Greek, Japanese, French, Italian and Brazilian Portuguese. Japanese uses /ja, French /fr, Italian /it, and Brazilian Portuguese /pt-BR; the selector displays their native names, including Português (Brasil). Portuguese wording and number/date formatting use the Brazilian locale.

Supported codes and native labels live in src/i8n/locales.ts. All four added catalogs contain the full interface message set; English legal documents retain a translated availability notice. Artisan-authored content and additional caption translations remain outside this change.

Japanese uses the pinned @fontsource-variable/noto-sans-jp package. Its Unicode-range font faces are served locally and load only the glyph subsets needed by a page, including the Japanese selector label on other locales. The OFL license is included at public/fonts/noto-sans-jp-LICENSE.txt. Review new copy with fluent speakers before production rollout.

### Locale URLs and SEO

The interface language is selected by URL: English keeps /about, while other languages use /tr/about, /ar/about, and equivalent prefixes. Browser language headers and old locale cookies do not override explicit URLs. User-authored biographies, product descriptions and story answers remain in their original language; additional caption translations are deferred.

Fully translated public editorial pages have canonical/hreflang metadata. Original-content record pages use one unprefixed canonical until content translation exists. Account/editor pages and search results are noindex. Public canonical URLs are listed in /sitemap.xml and advertised by /robots.txt.

Optional server settings are SITE_URL, PRIVACY_CONTACT_EMAIL and LEGAL_CONTACT_EMAIL; see MIGRATION.md. The email settings are public contact information when rendered, not secrets, but keeping their values in deployment configuration avoids changing code or every translation when correspondence ownership changes. Private environment files must remain untracked. An absent email uses the existing verified institutional/project contact page rather than a fabricated address.

### Readiness and translated API errors

- GET /health: HTTP 200 with { status: "healthy" } when the database responds, or HTTP 503 with { status: "unavailable" }. No sensitive diagnostics are returned.
- Validation error details retain path, message and code and may include origin, minimum and maximum. Clients use the codes and limits for localized messages rather than displaying raw English backend exceptions.
- Run all browser regressions with pnpm exec playwright test. They use only the local crafts_test environment and cover deterministic locale routing, SEO metadata, public-only sitemap entries, legal-language notices and authenticated editing.

### Localized input and signing compatibility

Country display names are localized without rewriting stored locations. Free-text regions and unknown country names remain as authored. New hashtags accept Unicode letters, combining marks, numbers and underscores, normalize to NFC and keep the existing 50-character limit; stored tags are not rewritten.

Signing supports non-Latin names and both UUID and standard authentication account IDs. Temporary key material is created in a private temporary directory and removed after use; certificate issuance does not write serial files beside read-only root-key mounts. Ownership is read from the active certificate issued by this installation, after native signature validation, rather than scanning arbitrary image bytes. Legacy UUID identities remain readable. Existing signed assets and trust settings are not rewritten.
