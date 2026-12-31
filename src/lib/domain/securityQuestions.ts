// Stored by key, so the wording can be improved without losing anyone's answer.
export const SECURITY_QUESTIONS: Record<string, string> = {
  first_pet: "What was the name of your first pet?",
  first_school: "What was the name of your first school?",
  birth_city: "In what city or town were you born?",
  first_job: "What was the name of the company at your first job?",
  childhood_street: "What street did you live on as a child?",
  childhood_friend: "What is the first name of your closest childhood friend?",
  first_car: "What was the make and model of your first car?",
  grandmother: "What is your maternal grandmother's first name?",
};

export const RECOVERY_ATTEMPT_LIMIT = 3;
export const MIN_ANSWER_LENGTH = 3;

/** Capitals and stray spaces shouldn't lock someone out of their own account. */
export const normalizeAnswer = (answer: string) => answer.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
