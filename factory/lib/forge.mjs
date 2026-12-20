// A real forge client over the `gh` CLI. Always creates a DRAFT pull request.
import { execFile } from "node:child_process";
export const ghForge = (cwd, execute = execFile) => ({
  findPullRequest: ({ head, base, tip, marker, repository }) => new Promise((resolve, reject) => {
    execute("gh", ["pr", "list", ...(repository ? ["-R", repository] : []), "--head", head, "--state", "open", "--json", "url,isDraft,baseRefName,headRefOid,body,headRefName,isCrossRepository", "--limit", "2"], { cwd, timeout: 60000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`Could not check existing pull requests. ${stderr || err.message}`));
      try {
        const rows = JSON.parse(String(stdout));
        if (!Array.isArray(rows)) throw new Error("Expected a list of pull requests.");
        if (!rows.length) return resolve(null);
        const [r] = rows;
        if (marker && (!r?.body?.includes(marker) || r.headRefName !== head || r.isCrossRepository !== false)) throw new Error("Draft operation marker or repository does not match.");
        if (rows.length !== 1 || !r?.url || r.baseRefName !== base || !tip || r.headRefOid !== tip) throw new Error("The open pull requests do not uniquely match the approved base and commit. Check GitHub before retrying.");
        resolve({ url: r.url, draft: r.isDraft === true });
      } catch (error) { reject(error); }
    });
  }),
  createPullRequest: ({ head, base, title, body, repository }) => new Promise((resolve, reject) => {
    execute("gh", ["pr", "create", ...(repository ? ["-R", repository] : []), "--draft", "--head", head, "--base", base, "--title", title, "--body", body], { cwd, timeout: 60000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message)));
      const url = String(stdout).trim();
      if (!/^https?:\/\/\S+$/.test(url)) return reject(new Error("GitHub did not confirm a pull request URL. Check the open drafts before retrying."));
      resolve({ url, draft: true });
    });
  }),
});
