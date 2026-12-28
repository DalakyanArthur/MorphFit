import { candidates, resolveChoice, semanticChoice } from "./names";
import { anchoredParts, partition } from "./fragments";
import { ambiguousLabel, catalog, known, normalizeName } from "../src/catalog";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  type Draft,
  workoutSchema,
  localParse,
  canon,
  blank,
  normalizeNumbers,
  prepareSpeech,
  workoutTitle,
  tidySpeech,
} from "../src/domain";

export const retryHint="\nПовторная попытка. Проверь сокращения по контексту и exerciseSuggestions, id, дословность evidence, все числа и count. Если название всё ещё неоднозначно, задай один конкретный вопрос о недостающем отличии.";
export const prompt = readFileSync("prompts/workout.txt", "utf8");
const shape = z.object({
  title: z.string(),
  question: z.string(),
  exercises: z.array(
    z.object({
      name: z.string(),
      catalogId: z.int().optional(),
      note: z.string(),
      evidence: z.string(),
      sets: z.array(z.object({ kg: z.number(), reps: z.int() })),
    }),
  ),
});
const row = shape.shape.exercises.element.extend({
  catalogId: z.int(),
  sets: z.array(z.object({ kg: z.number(), reps: z.int(), count: z.int() })),
});
const chunk = z.object({
  id: z.int(),
  question: z.string(),
  exercises: z.array(row),
});
export const jsonSchema = z.toJSONSchema(z.object({ fragments: z.array(chunk) }), {
  target: "draft-7",
});
delete jsonSchema.$schema;
const api = "https://api.giga.chat/v1";
const auth = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
export function settings(root: string) {
  const file = join(root, ".env");
  const env = existsSync(file)
    ? parseEnv(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
    : {};
  const key = (
    env.GIGACHAT_CREDENTIALS ||
    process.env.GIGACHAT_CREDENTIALS ||
    ""
  )
    .trim()
    .replace(/^Basic\s+/i, "");
  const model =
    env.GIGACHAT_MODEL || process.env.GIGACHAT_MODEL || "GigaChat-2-Pro";
  const cap = (name:string, fallback:number, max:number) => {
    const n = Number(env[name] ?? process.env[name]);
    return Number.isInteger(n) && n>=0 ? Math.min(n,max) : fallback;
  };
  const remote=process.env.MORPH_RELAY_URL;
  const invite=process.env.MORPH_INVITE;
  const relay=remote && invite ? {url:remote,invite}:null;
  return { key, model,relay,configured:!!(relay||key), limits: {
    daily:cap("ANALYSIS_USER_DAILY",5,1000), total:cap("ANALYSIS_GLOBAL_DAILY",20,10000),
    chars:cap("ANALYSIS_INPUT_CHARS",4000,8000), tokens:cap("ANALYSIS_OUTPUT_TOKENS",1200,2400),
    exercises:cap("ANALYSIS_EXERCISES",6,12), retries:cap("ANALYSIS_RETRIES",1,1),
  } };
}
export class RemoteError extends Error {
  constructor(
    public status: number,
    public wait = 0,
  ) {
    super("remote");
  }
}
export function explain(err: unknown) {
  if (err instanceof RemoteError) {
    if ([401, 403].includes(err.status))
      return "Доступ отклонён. Проверь Authorization Key и доступ к модели.";
    if (err.status === 429) return "Лимит GigaChat. Повтори позже.";
    if (err.status === 400 || err.status === 422)
      return "GigaChat отклонил запрос. Проверь ключ и модель.";
  }
  if (
    err instanceof Error &&
    (err.name === "TimeoutError" || err.name === "AbortError")
  )
    return "GigaChat долго не отвечает.";
  return "GigaChat недоступен. Проверь сеть и сертификаты.";
}
const spokenNumbers: Record<string, number> = {
  пяток: 5,
  пятерку: 5,
  пятерка: 5,
  шестерку: 6,
  семерку: 7,
  восьмерку: 8,
  девятку: 9,
  десятку: 10,
  десятка: 10,
  дюжину: 12,
  дюжина: 12,
  двадцатку: 20,
  тридцатку: 30,
  полтинник: 50,
  сотку: 100,
  сотня: 100,
};

function userHint(e: unknown) {
  if (e instanceof RemoteError && e.status === 429)
    return "Лимит онлайн-разбора исчерпан. Повтори позже или заполни вручную.";
  if (e instanceof RemoteError && [401, 403].includes(e.status))
    return "Онлайн-разбор не подключён. Проверь доступ в настройках.";
  if (e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name))
    return "Время ожидания истекло. Попробуй ещё раз.";
  return "Онлайн-разбор недоступен. Проверь подключение или введи упражнение вручную.";
}
function mismatch(source: string) {
  const m = canon(source).match(
    /(\d+)\s*подход(?:а|ов)?[\s,:—-]+(\d+(?:[\s,]+(?:и\s+)?\d+)+)[.!]?$/,
  );
  if (!m) return "";
  const values = m[2].match(/\d+/g) ?? [];
  return values.length !== Number(m[1])
    ? "Указано подходов — " +
        m[1] +
        ", значений повторений — " +
        values.length +
        ". Проверь список повторений."
    : "";
}
function issueText(source: string, reason: string) {
  const detail = mismatch(source);
  if (detail) return detail;
  if (/\d+\s+\d+\s+\d+/.test(source) && reason.startsWith("Уточни"))
    return "Неясен порядок чисел. Укажи вес, подходы и повторы.";
  return reason || "Уточни название упражнения, вес и повторы.";
}
function supportedName(name: string, quote: string) {
  const key = normalizeName(name);
  const entry = catalog.find((c) => c.name === key);
  const tokens = (s: string) => canon(s).match(/[а-яa-z]{3,}/g) ?? [];
  const words = tokens(quote);
  const stems = (w: string) =>
    w
      .replace(/^пожал$/, "жим")
      .replace(/^подтянул.*$/, "подтягивания")
      .replace(/^отжался$/, "отжимания")
      .replace(/^присел$/, "присед")
      .replace(
        /(?:иями|ами|ями|ах|ях|ов|ый|ой|ом|ем|ий|ая|яя|ые|ие|ию|ия|ую|им|ым|а|я|е|и|ы|у|ю)$/,
        "",
      );
  return [name, ...(entry?.aliases ?? []), key].some((label) => {
    const required = tokens(label);
    return (
      required.length > 0 &&
      required.every((w) => words.some((t) => stems(t) === stems(w) || t === w))
    );
  });
}
function verifyRoles(source: string, sets: { kg: number; reps: number }[]) {
  const normalized = source.replace(/[а-я]+/g, (w) =>
    spokenNumbers[w] ? String(spokenNumbers[w]) : w,
  );
  const weights = new Set<number>(),
    reps = new Set<number>();
  let count = 0,
    available = 0;
  for (const m of normalized.matchAll(/\d+(?:\.\d+)?/g)) {
    const n = Number(m[0]),
      left = normalized.slice(0, m.index),
      right = normalized.slice(m.index! + m[0].length);
    if (
      /^\s*(кг|килограмм|кило(?![а-я]))/.test(right) ||
      /(?:вес(?:ом)?|по весу)\s*[:—-]?\s*$/.test(left)
    )
      weights.add(n);
    else if (
      /^\s*(?:подход|сет|[а-я]+\s+по\s+\d|[хx×*]\s*\d|по\s+\d)/.test(right)
    )
      count += n;
    else {
      reps.add(n);
      available++;
    }
  }
  if (!count && sets.length > Math.max(1, available)) throw Error("count");
  if (count && count !== sets.length) throw Error("count");
  if (
    sets.some(
      (s) =>
        (s.kg !== -1 && !weights.has(s.kg)) ||
        (s.reps !== -1 && !reps.has(s.reps)),
    )
  )
    throw Error("roles");
  if ([...reps].some((n) => !sets.some((s) => s.reps === n)))
    throw Error("reps");
  if ([...weights].some((n) => !sets.some((s) => s.kg === n)))
    throw Error("weight");
}

function expandSets(item: z.infer<typeof chunk>) {
  return item.exercises.map((e) => {
    let total = 0;
    return {
      ...e,
      sets: e.sets.flatMap(({ count, kg, reps }) => {
        if (count < 1 || (total += count) > 20)
          throw Error("count");
        if (
          count > 1 &&
          !normalizeNumbers(e.evidence)
            .match(/\d+/g)
            ?.map(Number)
            .includes(count)
        )
          throw Error("count");
        return Array.from({ length: count }, () => ({
          kg,
          reps,
        }));
      }),
    };
  });
}

export function checkAnswer(
  data: unknown,
  text: string,
  choices = candidates(text),
  semantic = false,
  voice = false,
): Draft {
  const raw = shape.parse(data);
  // A retrospective note can be quoted at the start of the next row by ASR.
  // Move the entire quoted prefix, so evidence still matches the source.
  for (let i = 1; i < raw.exercises.length; i++) {
    const previous = raw.exercises[i - 1], current = raw.exercises[i];
    const note = current.note.trim();
    if (!/^(?:последний подход|на последнем подходе|в последнем подходе)/i.test(note) ||
        !canon(current.evidence).startsWith(canon(note)) || /\d/.test(note)) continue;
    const before = text.indexOf(previous.evidence);
    const start = text.indexOf(current.evidence, before + previous.evidence.length);
    if (before < 0 || start < 0 || previous.note || !current.evidence.startsWith(note) ||
        !/^[\s,.;!—–-]*$/.test(text.slice(before + previous.evidence.length, start))) continue;
    previous.evidence = text.slice(before, start + note.length);
    previous.note = note;
    current.evidence = current.evidence.slice(note.length).replace(/^[\s,.;!—–-]+/, "");
    current.note = "";
  }
  if (mismatch(text) && raw.exercises.length) throw Error("count");
  if (!raw.exercises.length) {
    if (raw.question.trim() && !localParse(text).some((e) => known(e.name)))
      return {
        title: workoutTitle(text) ?? "Силовая тренировка",
        mode: "GigaChat",
        message: raw.question.trim(),
        exercises: [blank()],
      };
    throw Error("empty");
  }
  const exact = localParse(text);
  const quoted: string[] = [];

  const exercises = raw.exercises.map(
    ({ name, note, sets, evidence, catalogId }) => {
      let suggestedAlias: string | undefined;
      if (
        !evidence.trim() ||
        !canon(text).includes(canon(evidence)) ||
        !sets.length ||
        (note && !canon(evidence).includes(canon(note)))
      )
        throw Error("evidence");
      quoted.push(evidence);
      const verified = anchoredParts(evidence)?.flatMap(p => p.local) ?? localParse(evidence);
      const allowed = voice ? candidates(evidence) : choices;
      if (verified.length > 1 && verified.every((e) => known(e.name)))
        throw Error("coverage");
      if (verified.length === 1 && known(verified[0].name)) {
        const e = verified[0];
        if (
          JSON.stringify(e.sets.map((s) => [s.kg, s.reps])) !==
          JSON.stringify(
            sets.map((s) => [
              s.kg === -1 ? null : s.kg,
              s.reps === -1 ? null : s.reps,
            ]),
          )
        )
          throw Error("numbers");
        name = e.name;
        note = e.note;
      } else {
        const normalized = normalizeNumbers(canon(evidence)).replace(
          /(\d),(\d+)\s*(кг|килограмм)/g,
          "$1.$2 $3",
        );
        if (catalogId !== undefined && catalogId !== 0) {
          if (semantic && !allowed.length) {
            const label = name.trim();
            name = semanticChoice(catalogId, label, evidence);
            if (!known(label) && /^[а-яёa-z][а-яёa-z .-]{0,78}[а-яёa-z]$/i.test(label))
              suggestedAlias = label;
          } else name = resolveChoice(catalogId, evidence, allowed);
        } else {
          if (ambiguousLabel(name) || !supportedName(name, normalized))
            throw Error("name");
          if (catalogId === 0 && known(normalizeName(name))) {
            const entry = allowed.find((c) => c.name === normalizeName(name));
            if (!entry || !canon(evidence).includes(canon(name)))
              throw Error("name");
            name = resolveChoice(entry.id, evidence, allowed);
          }
        }
        verifyRoles(normalized, sets);
      }
      return {
        name: normalizeName(tidySpeech(name)),
        ...(suggestedAlias ? { suggestedAlias } : {}),
        note:
          canon(note) === canon(evidence) || canon(note) === canon(text)
            ? ""
            : note,
        sets: sets.map((s) => ({
          kg: s.kg === -1 ? null : s.kg,
          ...(s.reps === -1 ? { reps: null, done: false } : { reps: s.reps }),
        })),
      };
    },
  );
  if (!raw.question.trim()) {
    if (exact.length > exercises.length && exact.every((e) => known(e.name)))
      throw Error("coverage");
    const remaining = canon(text);
    let uncovered = remaining;
    for (const quote of quoted) {
      if (!uncovered.includes(canon(quote))) throw Error("coverage");
      if (voice) {
        const pos = uncovered.indexOf(canon(quote));
        if (/\d/.test(uncovered.slice(0,pos))) throw Error("coverage");
        uncovered = uncovered.slice(pos + canon(quote).length);
      } else uncovered = uncovered.replace(canon(quote), " ");
    }
    if (/\d/.test(uncovered)) throw Error("coverage");
  }
  return {
    title:
      workoutTitle(text) ||
      raw.title.trim().slice(0, 64) ||
      "Силовая тренировка",
    mode: "GigaChat",
    exercises: workoutSchema.shape.exercises.parse(exercises),
    message: raw.question,
  };
}
export function fallback(text: string, message: string): Draft {
  const exercises = localParse(text);
  return {
    mode: exercises.length ? "Локальный разбор" : "Ручной ввод",
    title: workoutTitle(text) ?? "Силовая тренировка",
    exercises: exercises.length ? exercises : [blank()],
    message: exercises.length
      ? "Проверь, что все подходы на месте."
      : /GigaChat|ключ|модел|сертификат|Authorization/i.test(message)
        ? "Не удалось разобрать запись. Повтори попытку или заполни вручную."
        : message,
  };
}
export function giga(root: string, request = fetch) {
  let token = "",
    expires = 0,
    previousKey = "",
    busy = false;
  async function send(url: string, init: RequestInit, until: number) {
    const res = await request(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(Math.max(1, until - Date.now())),
    });
    if (!res.ok) {
      const retry = res.headers.get("retry-after");
      throw new RemoteError(
        res.status,
        retry ? Number(retry) * 1000 || Date.parse(retry) - Date.now() || 0 : 0,
      );
    }
    return res.json();
  }
  async function viaRelay(relay:{url:string,invite:string},task:string,input:string,until:number){
    const url=new URL(relay.url);
    if(url.protocol!=="https:"||url.username||url.password) throw Error("HTTPS required");
    if(url.search||url.hash) throw Error("Invalid relay URL");
    const endpoint = url.hostname === "functions.yandexcloud.net"
      ? url.href.replace(/\/$/,"") + "?task=" + encodeURIComponent(task)
      : url.href.replace(/\/$/,"") + "/v1/" + task;
    const headers: Record<string,string> = { "Content-Type": "application/json" };
    if (url.hostname === "functions.yandexcloud.net") headers["X-Morph-Invite"] = relay.invite;
    else headers.Authorization = "Bearer " + relay.invite;
    return send(endpoint,{method:"POST",headers,body:JSON.stringify({input})},until);
  }
  async function authorize(key: string, until: number) {
    if (previousKey === key && token && Date.now() + 60000 < expires)
      return token;
    const response = await send(
      auth,
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + key,
          RqUID: randomUUID(),
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: "scope=GIGACHAT_API_PERS",
      },
      until,
    );
    if (!response.access_token) throw new RemoteError(401);
    previousKey = key;
    token = response.access_token;
    expires = Number(response.expires_at);
    return token;
  }
  function completion(jwt:string, model:string, deadline:number, system:string,
    input:string, schema:object, max_tokens:number) {
    return send(api + "/chat/completions", {
      method:"POST",
      headers:{ Authorization:"Bearer "+jwt, "Content-Type":"application/json" },
      body: JSON.stringify({ model,stream:false,max_tokens,temperature:0.1,
        response_format:{type:"json_schema",schema,strict:true},
        messages:[{role:"system",content:system},{role:"user",content:input}] }),
    },deadline);
  }
  return {
    async analyze(config:ReturnType<typeof settings>, system:string,input:string,schema:object, deadline:number,onCall:()=>void) {
      if(config.relay){onCall();return viaRelay(config.relay,'analysis',input,deadline)}
      const jwt=await authorize(config.key,deadline);
      onCall();
      return completion(jwt,config.model,deadline,system,input,schema,config.limits.tokens);
    },
    async check() {
      const { key, model,relay } = settings(root);
      if (!key && !relay)
        return {
          ok: false,
          message:
            "Ключ не добавлен. Укажи Authorization Key в локальном файле .env.",
        };
      try {
        const until = Date.now() + 12000;
        if(relay)return await viaRelay(relay,'check','',until);
        const jwt = await authorize(key, until);
        const info = await send(
          api + "/models",
          { headers: { Authorization: "Bearer " + jwt } },
          until,
        );
        const ok = info.data?.some((m: { id: string }) => m.id === model);
        return {
          ok: !!ok,
          message: ok
            ? "Подключено · " + model
            : "Ключ принят, но модель " + model + " недоступна.",
        };
      } catch (e) {
        expires = 0;
        return { ok: false, message: explain(e) };
      }
    },
    async parse(text: string, expand = (s: string) => s, voice = false) {
      const started = Date.now();
      const transcript = text;
      text = expand(prepareSpeech(text));
      const parts = partition(text);
      const pending = new Map<number, string>();
      const completed = new Map<number, Draft>();
      const reasons = new Map<number, string>();
      let requests = 0;
      parts.forEach((p, id) => {
        if (!p.local.length) {
          const problem = mismatch(p.text);
          if (problem) reasons.set(id, problem);
          else pending.set(id, p.text);
        }
      });
      const title = workoutTitle(text) ?? "Силовая тренировка";
      const recover = (error = "") => {
        const exercises = parts.flatMap(({ local }, id) =>
          local.length
            ? local
            : (completed.get(id)?.exercises.filter((e) => e.name.trim()) ?? []),
        );
        const metrics = {
          local: parts.reduce((n, p) => n + p.local.length, 0),
          remote: completed.size,
          requests,
          elapsedMs: Date.now() - started,
        };
        const issues = parts.flatMap(({ text }, index) => {
          const modelQuestion = completed.get(index)?.message.trim();
          if (!pending.has(index) && !modelQuestion && !reasons.has(index))
            return [];
          return [
            {
              index,
              fragment: text,
              reason:
                modelQuestion || reasons.get(index) || issueText(text, error),
            },
          ];
        });
        const detail = issues
          .map(
            (i) =>
              "Фрагмент " +
              (i.index + 1) +
              " «" +
              i.fragment.slice(0, 100) +
              (i.fragment.length > 100 ? "…" : "") +
              "». " +
              i.reason,
          )
          .join(" ");
        const question = Array.from(completed.values())
          .map((d) => d.message)
          .filter(Boolean)
          .join(" ");
        if (!exercises.length)
          return {
            ...(question
              ? {
                  mode: "GigaChat",
                  title,
                  message: question,
                  exercises: [blank()],
                }
              : fallback(text, error)),
            message: detail || error || "Уточни запись.",
            issues,
            metrics,
          };
        if (!workoutSchema.shape.exercises.safeParse(exercises).success)
          return {
            mode: "Ручной ввод",
            title,
            exercises: [blank()],
            message: "Проверь данные и раздели запись на части.",
            issues,
            metrics,
          };
        return {
          title,
          exercises,
          metrics,
          mode: completed.size ? "GigaChat" : "Локальный разбор",
          issues,
          message: [
            issues.length ? "Часть записи не удалось разобрать." : "",
            detail,
          ]
            .filter(Boolean)
            .join(" "),
        };
      };
      if (!voice && !pending.size) return recover();
      if (parts.length > 12) return recover("Раздели запись на части.");
      const { key, model,relay } = settings(root);
      if (!key && !relay)
        return recover(
          "Уточни название упражнения и подходы. Онлайн-разбор не подключён.",
        );
      if (busy) return recover("Разбор уже идёт.");
      if (voice) {
        // Keep local rows intact until the whole correction passes validation.
        const local = parts.flatMap(p => p.local);
        const complete = parts.every(p => p.local.length) &&
          workoutSchema.shape.exercises.safeParse(local).success;
        const draft = complete ? local.map(e => [e.name,e.sets.map(s=>[s.kg,s.reps]),e.note]) : undefined;
        const suggestions = complete
          ? catalog.filter(c=>local.some(e=>e.name===c.name)).map(({id,name})=>({id,name}))
          : [];
        const input = JSON.stringify({
          voiceReview: true, draft,
          ...(transcript !== text && { transcript }),
          ...(!complete && {catalog:catalog.map(({id,name})=>[id,name])}),
          fragments:[{id:0,text,exerciseSuggestions:suggestions}],
        });
        if (input.length > 18000) return recover("Раздели длинную запись на части.");
        busy=true;
        try {
          const deadline=Date.now()+(complete?12000:40000);
          const jwt=relay?"":await authorize(key,deadline);
          requests++;
          const response=relay?await viaRelay(relay,"parse",input,deadline):
            await completion(jwt,model,deadline,prompt,input,jsonSchema,5200);
          const [item]=z.array(chunk).length(1).parse(JSON.parse(response.choices[0].message.content).fragments);
          if(item.id!==0 || item.exercises.length>12) throw Error("structure");
          const confirmed = complete && !item.exercises.length && !item.question.trim();
          const result = confirmed ? recover() : checkAnswer(
            {title,question:item.question,exercises:expandSets(item)}, text, [], true, true);
          if (!confirmed) {
            if (complete && (result.exercises.length < local.length || result.message))
              throw Error("coverage");
            // Preserve explicit observations even when another exercise is unresolved.
            for (const e of local) {
              if (!e.note) continue;
              const matches = result.exercises.filter(x => x.name === e.name);
              if (matches.length !== 1) continue;
              const owner = matches[0];
              if (!owner.note) owner.note = e.note;
              for (const other of result.exercises) {
                if (other !== owner && canon(other.note) === canon(e.note) &&
                    canon(text).split(canon(e.note)).length === 2) other.note = "";
              }
            }
          }
          return {...result,mode:"GigaChat",metrics:{local:local.length,remote:1,requests,elapsedMs:Date.now()-started}};
        } catch(e) {
          if(e instanceof RemoteError && e.status===401) expires=0;
          return recover(userHint(e));
        } finally {busy=false;}
      }
      const options = new Map(
        Array.from(pending, ([id, source]) => [id, candidates(source)]),
      );
      busy = true;
      try {
        const until = Date.now() + 65000;
        let correction = "";
        for (let i = 0; i < 2; i++) {
          try {
            const deadline = Math.min(Date.now() + 40000, until);
            const jwt = relay?'':await authorize(key, deadline);
            requests++;
            const input = 
              JSON.stringify({
                        ...(Array.from(pending.keys()).some(id => !options.get(id)?.length)
                          ? { catalog: catalog.map(({id,name}) => [id, name]) } : {}),
                        fragments: Array.from(pending, ([id, text]) => ({
                          id,
                          text,
                          exerciseSuggestions: options.get(id),
                        })),
                      });
            const answer=relay?await viaRelay(relay,i?'retry':'parse',input,deadline):await completion(jwt,model,deadline,prompt + correction,input,jsonSchema,5200);
            let results: unknown[] = [];
            try {
              const data = JSON.parse(answer.choices[0].message.content);
              if (Array.isArray(data?.fragments)) results = data.fragments;
            } catch {
              /* malformed response: retry pending fragments */
            }
            for (const [id, source] of pending) {
              reasons.delete(id);
              const matches = results.filter(
                (item) =>
                  item &&
                  typeof item === "object" &&
                  "id" in item &&
                  item.id === id,
              );
              if (matches.length !== 1) continue;
              try {
                const item = chunk.parse(matches[0]);
                if (item.exercises.length > 12) continue;
                const exercises = expandSets(item);
                const valid = checkAnswer(
                  { title: "", question: item.question, exercises },
                  source,
                  options.get(id),
                  true,
                );
                // Retry a clarification only if there is a concrete name to recheck.
                if (
                  i === 0 &&
                  valid.message.trim() &&
                  !exercises.length &&
                  (options.get(id)?.length ||
                    localParse(source).some((e) => ambiguousLabel(e.name)))
                ) {
                  reasons.set(id, valid.message.trim());
                  continue;
                }
                completed.set(id, valid);
                pending.delete(id);
              } catch (issue) {
                const code = issue instanceof Error ? issue.message : "";
                if (code === "name")
                  reasons.set(
                    id,
                    "Не удалось подтвердить название упражнения. Уточни его в записи.",
                  );
                if (code === "count")
                  reasons.set(
                    id,
                    "Проверь количество подходов и список повторений.",
                  );
                if (["numbers", "roles", "weight", "reps"].includes(code))
                  reasons.set(
                    id,
                    "Не удалось сопоставить вес и повторы. Укажи вес в кг и повторы отдельно.",
                  );
              }
            }
            if (!pending.size) return recover();
            correction = retryHint;
          } catch (e) {
            if (e instanceof RemoteError && e.status === 401) expires = 0;
            if (
              i ||
              (e instanceof RemoteError &&
                e.status < 500 &&
                ![401, 429].includes(e.status))
            )
              return recover(userHint(e));
            const wait = Math.max(
              350 + Math.random() * 250,
              e instanceof RemoteError ? e.wait : 0,
            );
            if (Date.now() + wait + 1500 > until) return recover(userHint(e));
            await new Promise((resolve) => setTimeout(resolve, wait));
          }
        }
        return recover(
          "Не удалось подтвердить название или числа. Уточни упражнение, вес и повторы.",
        );
      } finally {
        busy = false;
      }
    },
  };
}
