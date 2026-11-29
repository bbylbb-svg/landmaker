
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

type Row = Record<string, unknown>;

const TZ = "Asia/Seoul";
const encoder = new TextEncoder();

function str(v: unknown): string {
  return v == null ? "" : String(v);
}

function escapeICS(v: unknown): string {
  return str(v)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function fold(line: string): string {
  const chunks: string[] = [];
  let current = "";
  let bytes = 0;

  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      chunks.push(current);
      current = " ";
      bytes = 1;
    }
    current += char;
    bytes += size;
  }

  chunks.push(current);
  return chunks.join("\r\n");
}

function utcStamp(v: unknown): string {
  const d = new Date(str(v));
  if (!Number.isFinite(d.getTime())) {
    return "20261101T000000Z";
  }
  return d.toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function validDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === v;
}

function validTime(v: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(v)) return false;
  const [h, m] = v.split(":").map(Number);
  return h >= 0 && h < 24 && m >= 0 && m < 60;
}

function localDate(date: string, time: string): string {
  return date.replace(/-/g, "") +
    "T" + time.replace(":", "") + "00";
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  const next = total % 1440;
  return String(Math.floor(next / 60)).padStart(2, "0") +
    ":" + String(next % 60).padStart(2, "0");
}

function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function entries(v: unknown): Row[] {
  return Array.isArray(v)
    ? v.filter(
        (x): x is Row =>
          x !== null &&
          typeof x === "object" &&
          !Array.isArray(x)
      )
    : [];
}

function getSeoulToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    const token = Deno.env.get("LANDMAKER_CALENDAR_TOKEN");

    if (!token || url.searchParams.get("token") !== token) {
      return new Response("Unauthorized", { status: 401 });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: workspace, error } = await supabase
      .from("lm_cloud_workspace")
      .select("version, data")
      .eq("id", 1)
      .single();

    if (error || !workspace) {
      console.error("Workspace read failed", error);
      return new Response("Workspace unavailable", {
        status: 500
      });
    }

    const state = workspace.data as Row;
    const schedules = entries(state.schedules);
    const auditLog = entries(state.auditLog);

    // 네이버에서 가져온 일정 중 랜드메이커에서
    // 실제로 수정한 일정 ID를 수집
    const modifiedIds = new Set<string>();

    for (const log of auditLog) {
      if (
        str(log.group) === "schedules" &&
        str(log.action) === "수정" &&
        str(log.recordId)
      ) {
        modifiedIds.add(str(log.recordId));
      }
    }

    // 구독 일정의 조회 범위
    // 한국시간 오늘부터 1년 후까지
    const today = getSeoulToday();
    const fromDate = today;
    const toDate = addDays(today, 366);

    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Landmaker//Calendar Export//KO",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:랜드메이커 변경일정",
      "X-WR-TIMEZONE:Asia/Seoul"
    ];

    const nowStamp = utcStamp(new Date().toISOString());
    const seenIds = new Set<string>();

    for (const s of schedules) {
      const id = str(s.id);
      const date = str(s.date);
      const source = str(s.source).toLowerCase();
      const title = str(s.content).trim();
      if (str(s.kind).toLowerCase() === "todo" || title === "업무 일정") continue;

      if (!id || !validDate(date) || !title) continue;
      if (date < fromDate || date > toDate) continue;
      if (seenIds.has(id)) continue;

      const imported = source === "naver-ics";

      // 네이버에서 가져온 원본은 수정 기록이
      // 확인된 경우에만 내보냄
      if (imported && !modifiedIds.has(id)) {
        continue;
      }

      seenIds.add(id);

      const startTime = str(s.time).trim();
      const endTime = str(s.endTime).trim();
      const allDay = s.allDay === true;
      // 시간 미지정 일반 일정은 임의로 종일 변환하지 않는다.
      if (!allDay && !validTime(startTime)) continue;

      // 원본 네이버 일정은 원래 UID를 유지한다. 신규 일정 UID는 변경하지 않는다.
      const uid = imported && str(s.sourceUid) && !str(s.sourceUid).includes("|")
        ? str(s.sourceUid) : id + "@landmaker";
      const updatedAt = str(s.updatedAt);
      const lastModified = updatedAt &&
        Number.isFinite(new Date(updatedAt).getTime())
        ? utcStamp(updatedAt)
        : nowStamp;

      lines.push("BEGIN:VEVENT");
      lines.push("UID:" + uid);
      lines.push("DTSTAMP:" + nowStamp);
      lines.push("LAST-MODIFIED:" + lastModified);
      lines.push("SUMMARY:" + escapeICS(title));

      if (allDay) {
        lines.push(
          "DTSTART;VALUE=DATE:" +
          date.replace(/-/g, "")
        );
        lines.push(
          "DTEND;VALUE=DATE:" +
          addDays(validDate(str(s.endDate)) && str(s.endDate) >= date ? str(s.endDate) : date, 1).replace(/-/g, "")
        );
      } else {
        const finish = validTime(endTime)
          ? endTime
          : addMinutes(startTime, 60);

        const configuredEnd = str(s.endDate);
        const finishDate = validDate(configuredEnd) && configuredEnd >= date
          ? configuredEnd : date;
        const nextDay = finishDate === date && finish <= startTime;

        lines.push(
          "DTSTART;TZID=Asia/Seoul:" +
          localDate(date, startTime)
        );
        lines.push(
          "DTEND;TZID=Asia/Seoul:" +
          localDate(
            nextDay ? addDays(date, 1) : finishDate,
            finish
          )
        );
      }

      const details: string[] = [];
      if (str(s.description)) details.push(str(s.description));

      if (str(s.staff)) {
        details.push("담당: " + str(s.staff));
      }

      if (s.done === true) {
        details.push("랜드메이커 완료");
      }

      if (details.length) {
        lines.push(
          "DESCRIPTION:" + escapeICS(details.join("\n"))
        );
      }

      if (str(s.place)) {
        lines.push(
          "LOCATION:" + escapeICS(s.place)
        );
      }

      lines.push("STATUS:CONFIRMED");
      lines.push("END:VEVENT");
    }

    lines.push("END:VCALENDAR");

    const ics = lines.map(fold).join("\r\n") + "\r\n";

    return new Response(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition":
          'inline; filename="landmaker-calendar.ics"',
        "Cache-Control": "no-store, max-age=0",
        "X-Landmaker-Version": str(workspace.version)
      }
    });
  } catch (err) {
    console.error("Calendar export error", err);
    return new Response("Calendar export failed", {
      status: 500
    });
  }
});
