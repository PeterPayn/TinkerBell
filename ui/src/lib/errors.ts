// Error codes from the core (RF3). The core sends `{ code, message }`; the UI shows a plain
// sentence for the code and falls back to the technical message only for codes it does not know.
// Codes live in crates/tinkerbell-core/src/api.rs (`ApiError::code`) and db.rs (`DbError::code`).

export class ApiFailure extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ApiFailure";
    this.code = code;
  }
}

/** Turns whatever a transport threw (a JSON string from the exe, a plain string from a shell command, an Error) into an ApiFailure. */
export function failureFrom(e: unknown): ApiFailure {
  if (e instanceof ApiFailure) return e;
  if (typeof e === "string" && e.startsWith("{")) {
    try {
      const body = JSON.parse(e);
      if (typeof body?.code === "string") return new ApiFailure(body.code, String(body.message ?? ""));
    } catch {
      // not JSON: fall through to the plain text
    }
  }
  return new ApiFailure("other", e instanceof Error ? e.message : String(e));
}

/** Codes whose own message is already a plain sentence for the user (set by the shell or the core with a user-facing text). */
const OWN_MESSAGE = new Set(["system_tag", "stand_in", "file", "bad_import", "other"]);

const SENTENCES: Record<string, string> = {
  not_found: "This item no longer exists. It may have been deleted.",
  empty_text: "Type some text first.",
  bad_schedule: "That is not a date or repeat rule TinkerBell understands.",
  private_entry: "Private entries are not sent to the calendar.",
  duplicate_folder: "A folder with this name already exists.",
  duplicate_view: "A saved view with this name already exists.",
  duplicate_person: "A person with this name already exists.",
  duplicate_tag: "A tag with this name already exists.",
  already_imported: "This phone line was already imported.",
  bad_color: "A color looks like #1a2b3c.",
  read_only: "This database is newer than TinkerBell, so it is read-only. Update TinkerBell to change it.",
  locked: "The database is locked. Unlock it first.",
  wrong_key: "Wrong password or recovery key.",
  database: "TinkerBell could not read or write the database. Try again; if it keeps happening, check the log.",
  bad_args: "Something went wrong inside TinkerBell. Try again; if it keeps happening, check the log.",
  unknown_command: "Something went wrong inside TinkerBell. Try again; if it keeps happening, check the log.",
};

/** The sentence to show for any thrown value. */
export function errorText(e: unknown): string {
  const f = failureFrom(e);
  if (OWN_MESSAGE.has(f.code)) return f.message.replace(/^Error: /, "");
  return SENTENCES[f.code] ?? f.message;
}
