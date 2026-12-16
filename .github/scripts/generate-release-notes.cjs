const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

const [tag, outputDirectory] = process.argv.slice(2);
const { version } = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
const metadata = JSON.parse(fs.readFileSync("amo-metadata.json", "utf8"));

if (tag !== `v${version}` || !/^v\d+(\.\d+){0,3}$/.test(tag)) {
  throw new Error(`Release tag ${tag} must match manifest version ${version}.`);
}

const tagRef = `refs/tags/${tag}`;
const releaseCommit = git("rev-parse", `${tagRef}^{commit}`);
if (releaseCommit !== git("rev-parse", "HEAD")) {
  throw new Error(`The checkout must be at ${tag}.`);
}
git("merge-base", "--is-ancestor", releaseCommit, "origin/main");

const previousTag = git("describe", "--tags", "--first-parent", "--abbrev=0",
  "--match", "v[0-9]*", "--exclude", "*[!v0-9.]*", `${releaseCommit}^`);
const commits = git("log", "--abbrev=7", "--format=%h %s", `refs/tags/${previousTag}..${releaseCommit}`)
  .split("\n")
  .map((line) => {
    const space = line.indexOf(" ");
    const hash = space === -1 ? line : line.slice(0, space);
    const subject = space === -1 ? "" : line.slice(space + 1);
    const url = `https://github.com/${process.env.GITHUB_REPOSITORY}/commit/${hash}`;
    return { hash, subject, url };
  });

const lines = commits.map(({ hash, subject, url }) => {
  const text = subject
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/[\\`*_[\]]/g, "\\$&");
  return `- [${hash}](${url}) ${text}`.trimEnd();
});

metadata.version.release_notes = { "en-US": lines.join("\n") };
fs.writeFileSync(path.join(outputDirectory, "amo-metadata.json"), JSON.stringify(metadata, null, 2));
console.log(`version=${version}`);
