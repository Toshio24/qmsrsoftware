import { formatDateTime } from "@/lib/domain/format";

const MEANING: Record<string, string> = {
  AUTHORED: "Submitted as author",
  REVIEWED: "Reviewed and agreed",
  APPROVED: "Final approval",
  REJECTED: "Rejected / changes requested",
};

/** 21 CFR 11.50: each signature shows the signer's name, date/time and meaning. */
export function SignatureList({
  signatures,
}: {
  signatures: {
    id: string;
    meaning: string;
    signedAt: Date;
    contentHash: string;
    signer: { fullName: string; username: string };
  }[];
}) {
  return (
    <table className="table-base">
      <thead>
        <tr>
          <th>Signed by</th>
          <th>Meaning</th>
          <th>Date and time</th>
        </tr>
      </thead>
      <tbody>
        {signatures.map((s) => (
          <tr key={s.id}>
            <td>
              {s.signer.fullName}
              <span className="block text-xs text-muted">{s.signer.username}</span>
            </td>
            <td>{MEANING[s.meaning] ?? s.meaning}</td>
            <td>{formatDateTime(s.signedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
