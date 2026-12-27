# DPA signing

The Trust Center and the DPA page share the same signing gate. The DPA still applies automatically to customers who accept the terms. The existing request by email remains available in the agreement.

## Staging preview

Open `/dpa/sign` or `/fr/dpa/sign` on staging with fictitious details. Staging requires `APP_ENV` and `NEXT_PUBLIC_APP_ENV` both set to `staging`, plus `NEXT_PUBLIC_APP_URL=https://staging.mcpemails.com`. Leave all signing partner variables unset.

Enter the details, review them, repeat the representative's name and confirm authority. Download a PDF and check the sample page, the version, and the non-binding banner on every page. The browser reads the published blank PDF and builds the sample locally. No customer details, signature, or confirmation record go to a signing provider, our database, or an email service. Reset clears the preview and revokes its download URL.

## Releasing an approved signing template

The Trust Center can ship independently. Without approval the production signing links are hidden and the signing route renders the not-found page. The staging simulator cannot sign for either party.

1. Have the company approve the signing service, its privacy disclosures, verification and retention settings, and the exact template based on the current English PDF. The template must collect the legal company name, address, representative, title, authorization and signature. Lock the processor fields to the authorized company signer. The provider must supply the countersignature workflow, downloadable completed copy and evidence of signing. Validate the entire flow in the provider's sandbox. Do not upload a signature to the web project.
2. In the production web project only, verify both environment flags are explicitly `production` and the public app URL is `https://mcpemails.com`. Set the three server variables below and redeploy through the normal release. Do not enable a template with personal details, a secret or an individual invitation in its URL.
3. Check that the public DPA page shows the new link and the localized signing page names the reviewed provider domain. Confirm the provider serves the approved document without signing a live agreement.

| Variable | Required value |
| --- | --- |
| `DPA_SIGNING_APPROVED_VERSION` | Exact `DPA_VERSION` from `apps/web/app/[locale]/dpa/content.mjs` |
| `DPA_SIGNING_APPROVED_ORIGIN` | Approved HTTPS origin only, with no trailing slash |
| `DPA_SIGNING_TEMPLATE_URL` | Reusable public template URL on that origin with a simple path and no query or fragment |

The production page hands off to this template rather than accepting form entries itself. No data is prefilled by MCPEmails. A changed DPA version disables the handoff until the replacement template is approved. Retire superseded public links at the provider as well.

To roll back, disable the public template with the provider, unset the approval version and redeploy. Existing agreements and the public DPA remain available.

Run the checks from `apps/web` with `node --import ./scripts/register-dom-tests.mjs --test 'app/[[]locale[]]/dpa/sign/signing.test.mjs'`.

## Trust Center release follow-up

OWED: 2027-01-25 Review the first four full weeks of Trust Center inquiries in `/admin/growth/security-reviews`. Record distinct external contacts, prior checkouts and subsequent first subscription checkouts. The report covers tagged contact forms only. Direct email and anonymous downloads are outside these counts.
