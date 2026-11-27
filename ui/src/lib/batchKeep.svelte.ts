// LLM batch (LB4): the failed lines of the latest paste outlive the batch screen. They stay until the next paste
// shows new ones or the person clears the list.
import type { BatchProblem } from "../../../phone/batch.js";

export const kept = $state<{ problems: BatchProblem[] }>({ problems: [] });
