import type { Notifier, ProjectScope } from "@clickvox/core";
import { sendTo, type Recipient } from "./accounts";
import type { Messengers } from "./messengers";

/** Port: who asked to be told about this project. */
export interface AlertDirectory {
  recipients(scope: ProjectScope): Promise<{ readonly project: string; readonly people: readonly Recipient[] }>;
}

const MAX_TITLE = 200;
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);

export function teamNotifier(directory: AlertDirectory, messengers: Messengers, publicUrl: string): Notifier {
  return {
    async submitted(scope, feedback) {
      try {
        const { project, people } = await directory.recipients(scope);
        const title = oneLine(feedback.title);
        const message = {
          subject: `Nouveau retour sur ${project} : ${title}`,
          text: `Nouveau retour sur ${project}\n${oneLine(feedback.reporter.name)} : « ${title} »`,
          link: `${publicUrl}/dashboard/#/${scope.projectId}/${feedback.id}`,
        };
        await Promise.all(people.map((person) => sendTo(messengers, person, message)));
      } catch (error) {
        console.error("[alert]", error);
      }
    },
  };
}
