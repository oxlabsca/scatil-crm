"use server";

import {
  addNoteInput,
  completeFollowUpInput,
  createFollowUpInput,
  followUpRefInput,
  snoozeFollowUpInput,
} from "@/domain/schemas";
import { withTransaction } from "@/db";
import { workspaceAction } from "@/server/action-kit";
import { addNote, userActor } from "@/server/repositories/activities";
import {
  cancelFollowUp,
  completeFollowUp,
  scheduleFollowUp,
  snoozeFollowUp,
} from "@/server/repositories/follow-ups";

export const createFollowUpAction = workspaceAction({
  name: "follow_up.create",
  capability: "followups.write",
  input: createFollowUpInput,
  handler: (context, input) =>
    withTransaction(async (tx) => ({
      id: await scheduleFollowUp(tx, userActor(context), {
        assignedToUserId: input.assignedToUserId ?? context.userId,
        leadId: input.leadId,
        dealId: input.dealId,
        companyId: input.companyId,
        estimateId: input.estimateId,
        type: input.type,
        priority: input.priority,
        title: input.title,
        contextBrief: input.contextBrief,
        dueAt: new Date(input.dueAt),
      }),
    })),
});

export const snoozeFollowUpAction = workspaceAction({
  name: "follow_up.snooze",
  capability: "followups.write",
  input: snoozeFollowUpInput,
  handler: snoozeFollowUp,
});

export const completeFollowUpAction = workspaceAction({
  name: "follow_up.complete",
  capability: "followups.write",
  input: completeFollowUpInput,
  handler: completeFollowUp,
});

export const cancelFollowUpAction = workspaceAction({
  name: "follow_up.cancel",
  capability: "followups.write",
  input: followUpRefInput,
  handler: cancelFollowUp,
});

export const addNoteAction = workspaceAction({
  name: "note.add",
  capability: "activity.write",
  input: addNoteInput,
  handler: addNote,
});
