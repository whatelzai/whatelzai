/* Run with CHROME_PATH set to a local Chrome executable. No live quiz calls. */
import assert from "node:assert/strict";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { QuizPlayer } from "./app/quiz/[slug]/QuizPlayer";
      const questions = [1,2,3].map(n => ({
        id: String(n), prompt: "Question " + n,
        choices: [{id: "a"+n, label:"A"}, {id:"b"+n, label:"B"}]
      }));
      createRoot(document.body).render(<QuizPlayer slug="demo" title="Demo"
        questions={questions} archetypes={[]} ctaLabel="Start" />);
    `,
  },
  bundle: true,
  write: false,
  jsx: "automatic",
  plugins: [
    {
      name: "quiz-stubs",
      setup(builder) {
        builder.onResolve(
          { filter: /^(next\/navigation|@\/components\/auth\/AuthControls)$/ },
          (args) => ({ path: args.path, namespace: "stub" }),
        );
        builder.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents:
            "export const useRouter=()=>({push:path=>window.resultPath=path}),useUser=()=>({isSignedIn:true}),SignInButton=()=>null",
        }));
      },
    },
  ],
});
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const submissions = [];
  let unlocks = 0;
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    if (request.url() === "https://quiz.test/api/quiz/attempts/test/unlock") {
      unlocks++;
      return request.respond({ status: unlocks === 1 ? 503 : 200 });
    }
    if (request.url() === "https://quiz.test/api/quiz/attempts") {
      submissions.push(JSON.parse(request.postData()).answers);
      return request.respond({
        status: 200,
        contentType: "application/json",
        body: '{"attempt_id":"test"}',
      });
    }
    return request.respond({
      status: 200,
      contentType: "text/html",
      body: "<body></body>",
    });
  });
  await page.goto("https://quiz.test/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForSelector("button");
  await page.click("button");
  await page.waitForSelector("li button");
  for (const n of [1, 2, 3]) {
    assert.equal(
      await page.$eval("h2", (el) => el.textContent),
      "Question " + n,
    );
    await page.evaluate(() => {
      const buttons = document.querySelectorAll("li button");
      buttons[0].click();
      buttons[1].click();
    });
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  assert.deepEqual(submissions, [
    [1, 2, 3].map((n) => ({ q_id: String(n), choice_id: "a" + n })),
  ]);
  await page.waitForSelector('[role="alert"]');
  assert.equal(unlocks, 1, "failed unlock must wait for a manual retry");
  await page.waitForSelector("button");
  await page.click("button");
  await page.waitForFunction(
    () => window.resultPath === "/quiz/demo/result?a=test",
  );
  assert.equal(unlocks, 2);
} finally {
  await browser.close();
}
