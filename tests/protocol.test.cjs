const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { resolveLibraryFileRequest } = require("../electron/protocol.cjs");

test("the book protocol serves only catalogued PDF and EPUB files", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "reading-room-protocol-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const allowedPdf = path.join(directory, "Allowed book.pdf");
  const unlistedPdf = path.join(directory, "Private notes.pdf");
  const unlistedText = path.join(directory, "secret.txt");
  fs.writeFileSync(allowedPdf, "%PDF");
  fs.writeFileSync(unlistedPdf, "%PDF");
  fs.writeFileSync(unlistedText, "private");

  const urlFor = (filePath) => `alexandria-file://local/${encodeURIComponent(filePath)}`;
  const traversal = path.join(directory, "..", path.basename(directory), "Private notes.pdf");

  assert.equal(
    resolveLibraryFileRequest(urlFor(allowedPdf), [allowedPdf]),
    fs.realpathSync.native(allowedPdf),
  );
  assert.equal(resolveLibraryFileRequest(urlFor(unlistedPdf), [allowedPdf]), null);
  assert.equal(resolveLibraryFileRequest(urlFor(traversal), [allowedPdf]), null);
  assert.equal(resolveLibraryFileRequest(urlFor(unlistedText), [unlistedText]), null);
  assert.equal(resolveLibraryFileRequest(urlFor(allowedPdf), []), null);
  assert.equal(resolveLibraryFileRequest(`${urlFor(allowedPdf)}?download=1`, [allowedPdf]), null);
  assert.equal(resolveLibraryFileRequest(`${urlFor(allowedPdf)}#page=2`, [allowedPdf]), null);
  assert.equal(
    resolveLibraryFileRequest(`alexandria-file://user:pass@local/${encodeURIComponent(allowedPdf)}`, [
      allowedPdf,
    ]),
    null,
  );
  assert.equal(
    resolveLibraryFileRequest(`alexandria-file://local/${encodeURIComponent(allowedPdf + "\0.pdf")}`, [
      allowedPdf,
    ]),
    null,
  );
  assert.equal(resolveLibraryFileRequest("alexandria-file://other/book.pdf", [allowedPdf]), null);
  assert.equal(resolveLibraryFileRequest("not a valid URL", [allowedPdf]), null);
});
