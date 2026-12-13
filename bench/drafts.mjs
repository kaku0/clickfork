import { playwrightTest } from "../dist/export.js";
import { runDrafts } from "../test/helpers.mjs";

// A generated test deserves credit only if it passes on the reference and an
// actual assertion fails on the changed version. Click failures do not count.
export async function verifyDrafts(reports) {
  const cases = reports.flatMap((report) =>
    report.results.filter((row) => row.grade === "broken" && row.path.length).map((row) => ({ report, row }))
  );
  if (!cases.length) throw new Error("No broken paths to verify");
  for (const side of ["before", "after"]) {
    const specs = cases.map(({ report, row }) => playwrightTest({ ...report, after: report[side] }, row));
    const result = await runDrafts(specs);
    const errors = [];
    for (const spec of result.suites.flatMap((s) => s.specs)) {
      const error = spec.tests[0].results[0].error?.message ?? "";
      const correct =
        side === "before"
          ? spec.ok
          : !spec.ok && /toHaveAttribute|toBeChecked|toBeVisible|toHaveJSProperty/.test(error);
      if (!correct) errors.push([spec.title, error.slice(0, 400) || "Unexpected pass"]);
    }
    console.log(
      "Generated tests on " + side,
      specs.length - errors.length + "/" + specs.length,
      "as expected"
    );
    if (errors.length) {
      console.error(errors);
      process.exitCode = 1;
    }
  }
}
