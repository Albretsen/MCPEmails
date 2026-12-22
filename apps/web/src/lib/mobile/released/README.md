# Apps already in the stores

Each folder is a verbatim copy of the wire rules inside one submitted app build (`apps/mobile/src` at its tag), with only the imports changed. That build cannot be edited, and it rejects a whole response if one field breaks these rules.

`released.test.ts` runs the server's answers through every folder here. If it fails, change the server, never the copy.

- Add a folder when a new build is submitted.
- Delete a folder once that build is no longer in use.
