// A real forge client over the `gh` CLI. Always creates a DRAFT pull request.
import { execFile } from "node:child_process";
export const ghForge = (cwd) => ({
  findPullRequest: ({ head }) => new Promise((resolve) => {
    execFile("gh", ["pr", "list", "--head", head, "--state", "open", "--json", "url,isDraft", "--limit", "1"], { cwd }, (err, stdout) => {
      if (err) return resolve(null);
      try { const r = JSON.parse(String(stdout))[0]; resolve(r ? { url: r.url, draft: r.isDraft === true } : null); } catch { resolve(null); }
    });
  }),
  createPullRequest: ({ head, base, title, body }) => new Promise((resolve, reject) => {
    execFile("gh", ["pr", "create", "--draft", "--head", head, "--base", base, "--title", title, "--body", body], { cwd }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message)));
      resolve({ url: String(stdout).trim(), draft: true });
    });
  }),
});
