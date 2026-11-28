import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasActiveWarnings, parseWeatherPage } from "../dist/esm/parser.js";
import type { WarningLevel, WeatherPageData } from "../dist/esm/types.js";

function page(cells: string[], recommendation = "", issued = "2026-01-31 11:02:45"): string {
  return `<div>прогноза за: 01.02.2026 ${recommendation}</div>
    <div>издадена на: ${issued}</div>
    <table><tr><th>Община</th><th>Висока температура</th><th>Ниска температура</th><th>Вятър</th><th>Дъжд</th><th>Сняг и/или поледица</th></tr>
    <tr><td>Столична</td>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr></table>`;
}

function weather(overrides: Partial<WeatherPageData> = {}): WeatherPageData {
  return {
    forecastDate: "2026-02-01",
    issuedAt: "2026-01-31T11:02:45",
    recommendation: "",
    sofiaWarnings: [],
    ...overrides,
  };
}

describe("parseWeatherPage", () => {
  it("parses forecast date from page content", () => {
    const result = parseWeatherPage(page(["", "", "", "", ""]));
    assert.ok(result);
    assert.equal(result.forecastDate, "2026-02-01");
  });

  it("parses issued date from page content without adding a timezone", () => {
    const result = parseWeatherPage(page(["", "", "", "", ""]));
    assert.ok(result);
    assert.equal(result.issuedAt, "2026-01-31T11:02:45");
  });

  it("extracts recommendation text before the issued section", () => {
    const result = parseWeatherPage(page([], "Снеговалежи и образуване на снежна покривка до 10 cm."));
    assert.ok(result);
    assert.equal(result.recommendation, "Снеговалежи и образуване на снежна покривка до 10 cm.");
  });

  it("extracts warning notes from Sofia columns in provider order", () => {
    const result = parseWeatherPage(page([
      "",
      "Минимални температури от -14 до -9°С; Отрицателни максимални температури",
      "",
      "",
      "Първи сняг за сезона; Образуване на снежна покривка до 10 см; Заледяване на пътните настилки",
    ]));
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, [
      {
        type: "low_temperature",
        level: "yellow",
        notes: ["Минимални температури от -14 до -9°С", "Отрицателни максимални температури"],
      },
      {
        type: "snow_ice",
        level: "yellow",
        notes: ["Първи сняг за сезона", "Образуване на снежна покривка до 10 см", "Заледяване на пътните настилки"],
      },
    ]);
  });

  it("returns null if forecast date is not found", () => {
    assert.equal(parseWeatherPage("<div>No forecast date here</div>"), null);
  });

  it("handles empty table cells", () => {
    const result = parseWeatherPage(page(["", "", "", "", ""]));
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, []);
  });

  it("preserves missing table and missing Sofia row as empty warnings", () => {
    for (const html of [
      "<div>прогноза за: 1/2/2026</div>",
      "<div>прогноза за: 1-2-2026</div><table><tr><td>Пловдив</td><td>Вятър</td></tr></table>",
      "<div>прогноза за: 1.2.2026</div><table><tr><th>Столична</th></tr></table>",
    ]) {
      const result = parseWeatherPage(html);
      assert.ok(result);
      assert.equal(result.forecastDate, "2026-02-01");
      assert.deepEqual(result.sofiaWarnings, []);
    }
  });

  it("uses the current time when the issue timestamp is absent", () => {
    const before = Date.now();
    const result = parseWeatherPage("<div>прогноза за: 1.2.2026</div>");
    assert.ok(result);
    assert.ok(Date.parse(result.issuedAt) >= before);
    assert.ok(Date.parse(result.issuedAt) <= Date.now());
  });

  it("stops recommendation extraction at a table when issue metadata is absent", () => {
    const result = parseWeatherPage("<div>прогноза за: 01.02.2026 <b>Силен вятър</b></div><table><tr><td>Столична</td></tr></table>");
    assert.ok(result);
    assert.equal(result.recommendation, "Силен вятър");
  });

  const indicators: Record<Exclude<WarningLevel, "green">, string[]> = {
    red: ["red", "червен", "много опасно", "_r.", "level4", "danger4"],
    orange: ["orange", "оранжев", "опасно", "_o.", "level3", "danger3"],
    yellow: ["yellow", "жълт", "потенциално", "_y.", "level2", "danger2"],
  };
  for (const [level, markers] of Object.entries(indicators)) {
    for (const marker of markers) {
      it(`recognizes the legacy ${level} indicator ${marker}`, () => {
        const result = parseWeatherPage(page(["", "", `<span class="${marker}">Вятър</span>`, "", ""]));
        assert.ok(result);
        assert.deepEqual(result.sofiaWarnings, [{ type: "wind", level, notes: ["Вятър"] }]);
      });
    }
  }

  it("retains an explicit warning level even when the cell has no notes", () => {
    const result = parseWeatherPage(page(["", "", '<img src="wind_r.png">', "", ""]));
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, [{ type: "wind", level: "red", notes: [] }]);
  });

  it("reads only the exact Sofia municipality row in the selected forecast", () => {
    const other = "<tr><td>Своге</td><td></td><td></td><td class='red'>Силен вятър</td><td></td><td></td></tr>";
    const html = page(["", "", "", "", ""], "Няма опасност").replace("<tr><td>Столична", other + "<tr><td>Столична");
    const nextForecast = page(["", "", "Силен вятър", "", ""]).replace("01.02.2026", "02.02.2026");
    for (const input of [html, html.replace("<td>Столична</td>", "<td>Друга община</td>") + nextForecast]) {
      const result = parseWeatherPage(input);
      assert.ok(result);
      assert.deepEqual(result.sofiaWarnings, []);
      assert.equal(hasActiveWarnings(result), false);
    }
  });

  it("keeps actionable regional guidance and qualified advice alongside a local warning", () => {
    const advice = "Няма опасност от наводнения. Избягвайте откритите места.";
    const result = parseWeatherPage(page(["", "", "Силен вятър", "", ""], "Няма опасност. " + advice));
    assert.ok(result);
    assert.equal(result.recommendation, advice);
  });

  it("does not turn an uncolored all-clear cell or an empty provider placeholder into an alert", () => {
    const result = parseWeatherPage(page(["", "", "Няма опасност", "", ""], "---"));
    assert.ok(result);
    assert.equal(hasActiveWarnings(result), false);
  });

  it("keeps a recommendation-only hazard following a standalone all-clear", () => {
    const region = '<table id="myTable1"><tr bgcolor="#FFFF00"><th><h3>София</h3></th></tr><tr><td>';
    const result = parseWeatherPage(region + page(["", "", "", "", ""], "Няма опасност. Гъста мъгла."));
    assert.ok(result);
    assert.equal(result.recommendation, "Гъста мъгла.");
    assert.equal(hasActiveWarnings(result), true);
  });

  it("preserves a confirmed regional fog warning alongside a qualified flood all-clear", () => {
    const header = '<table id="myTable1"><tr bgcolor="#FFFF00"><th>София</th></tr><tr><td>';
    for (const recommendation of [
      "Няма опасност от наводнения. Гъста мъгла.",
      "Гъста мъгла. Няма опасност от наводнения.",
    ]) {
      const html = header + page(["", "", "", "", ""], recommendation);
      const result = parseWeatherPage(html);
      assert.ok(result);
      assert.deepEqual(result.sofiaWarnings, []);
      assert.equal(result.recommendation, recommendation);
      assert.equal(hasActiveWarnings(result), true);
    }
    const negative = parseWeatherPage(header + page(["", "", "", "", ""], "Няма опасност от мъгла. Следете прогнозата."));
    assert.ok(negative);
    assert.equal(hasActiveWarnings(negative), false);
  });

  it("requires a positive warning before carrying regional advice into an alert", () => {
    const html = page(["", "", "", "", ""], "Няма опасност. Следете прогнозата.");
    for (const input of [
      html,
      '<table id="myTable1"><tr bgcolor="#FFFF00"><th>София</th></tr><tr><td>' + html,
      '<table id="myTable1"><tr bgcolor="#00ff00"><th>София</th></tr><tr><td>' + html,
      '<table id="myTable1"><tr bgcolor="#FFFF00"><th>Своге</th></tr><tr><td>' + html,
      '<table id="myTable1"><tr bgcolor="#FFFF00"><th>София</th></tr></table>' + html,
    ]) {
      const result = parseWeatherPage(input);
      assert.ok(result);
      assert.equal(hasActiveWarnings(result), false);
    }
  });

  it("recognizes an unpunctuated all-clear as a separate paragraph or line", () => {
    for (const regional of [
      "<p>Няма опасност</p><p>Избягвайте откритите места.</p>",
      "Няма опасност<br>Избягвайте откритите места.",
    ]) {
      const result = parseWeatherPage(page(["", "", "Силен вятър", "", ""], regional));
      assert.ok(result);
      assert.equal(result.recommendation, "Избягвайте откритите места.");
      assert.equal(hasActiveWarnings(result), true);
    }
  });

  it("gives explicit colors priority over descriptions and requires affirmative unmarked cell text", () => {
    const result = parseWeatherPage(page([
      '<span class="green">Текст</span>',
      '',
      '<span class="yellow">Времето е потенциално опасно.</span>',
      'Няма опасност от силен дъжд.',
      '',
    ], "Няма опасност"));
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, [
      { type: "wind", level: "yellow", notes: ["Времето е потенциално опасно."] },
    ]);
    const clear = parseWeatherPage(page(["", "", "Няма опасност от силен вятър.", "", ""], "Няма опасност"));
    assert.ok(clear);
    assert.equal(hasActiveWarnings(clear), false);
    const mixed = parseWeatherPage(page(["", "", "Силен вятър. Няма опасност от наводнения.", "", ""]));
    assert.ok(mixed);
    assert.deepEqual(mixed.sofiaWarnings, [{ type: "wind", level: "yellow", notes: ["Силен вятър."] }]);
  });

  it("honors the provider's cell colors, including an empty colored warning and a green cell with text", () => {
    const html = `прогноза за: 01.02.2026<table><tr><td>Столична</td>
      <td style="background-color:#FF0000"></td><td bgcolor="#ff8800">Студ</td>
      <td style="background-color: #ffff00;">Вятър</td><td style="background-color:#00ff00">Няма опасност</td><td></td></tr></table>`;
    const result = parseWeatherPage(html);
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, [
      { type: "high_temperature", level: "red", notes: [] },
      { type: "low_temperature", level: "orange", notes: ["Студ"] },
      { type: "wind", level: "yellow", notes: ["Вятър"] },
    ]);
  });

  it("ignores empty semicolon-separated notes and columns after the first five", () => {
    const result = parseWeatherPage(page(["", "", " ; Вятър; ; Дъжд; ", "", "", "Ignored"]));
    assert.ok(result);
    assert.deepEqual(result.sofiaWarnings, [{ type: "wind", level: "yellow", notes: ["Вятър", "Дъжд"] }]);
  });
});

describe("hasActiveWarnings", () => {
  it("returns true when recommendation text exists", () => {
    assert.equal(hasActiveWarnings(weather({ recommendation: "Снеговалежи и образуване на снежна покривка до 10 cm." })), true);
  });

  it("returns true when warnings have notes", () => {
    assert.equal(hasActiveWarnings(weather({
      sofiaWarnings: [{ type: "snow_ice", level: "yellow", notes: ["Образуване на снежна покривка до 10 см"] }],
    })), true);
  });

  it("returns true when warnings have non-green level", () => {
    assert.equal(hasActiveWarnings(weather({
      sofiaWarnings: [{ type: "wind", level: "orange", notes: [] }],
    })), true);
  });

  it("returns false when no recommendation and no warnings", () => {
    assert.equal(hasActiveWarnings(weather()), false);
  });

  for (const recommendation of [
    "Няма опасност",
    "За София няма опасност от опасно време.",
    "Без опасност",
    "Не се очаква опасност от силни ветрове.",
  ]) {
    it(`ignores the no-danger recommendation: ${recommendation}`, () => {
      assert.equal(hasActiveWarnings(weather({ recommendation })), false);
    });
  }

  it("returns true when there are warnings even if recommendation says no danger", () => {
    assert.equal(hasActiveWarnings(weather({
      recommendation: "Няма опасност",
      sofiaWarnings: [{ type: "wind", level: "yellow", notes: ["Силен вятър"] }],
    })), true);
  });

  it("returns false when only green warnings exist with no-danger recommendation", () => {
    assert.equal(hasActiveWarnings(weather({
      recommendation: "Няма опасност",
      sofiaWarnings: [{ type: "wind", level: "green", notes: [] }],
    })), false);
  });
});
