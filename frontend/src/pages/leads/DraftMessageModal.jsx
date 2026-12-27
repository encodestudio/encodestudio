import { useState } from "react";
import { Copy, ExternalLink, Mail, MessageCircle } from "lucide-react";
import { addActivity, updateLead } from "../../lib/leadsApi.js";
import { draftMessage } from "../../lib/prospectMessage.js";
import { usePortal } from "./PortalContext.jsx";
import { Field, Modal } from "./ui.jsx";

/** A first message to a lead that came from Prospects. Nothing is sent from here: it opens in
 *  the user's own email app or WhatsApp, and they press send there. */
export default function DraftMessageModal({ lead, prospect, onClose, onLogged }) {
  const { user, notify } = usePortal();
  const [draft, setDraft] = useState(() => draftMessage(prospect, user.name));
  const digits = lead.phone.trim().startsWith("+") ? lead.phone.replace(/\D/g, "") : "";
  const [channel, setChannel] = useState(lead.email || !digits ? "email" : "whatsapp");
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const isEmail = channel === "email";
  const text = draft[channel];

  const href = isEmail
    ? lead.email && `mailto:${encodeURIComponent(lead.email)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(text.replace(/\n/g, "\r\n"))}`
    : digits && `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;

  const copy = () =>
    navigator.clipboard
      .writeText(isEmail ? `${draft.subject}\n\n${text}` : text)
      .then(() => {
        setOpened(true);
        notify("Message copied");
      })
      .catch(() => notify("Couldn't copy. Select the text and copy it instead.", "error"));

  const log = async () => {
    setBusy(true);
    try {
      await addActivity(lead.id, channel, isEmail ? `${draft.subject}\n\n${text}` : text);
      if (lead.status === "new") await updateLead(lead.id, { status: "contacted" });
      notify("Logged as sent");
      onLogged();
    } catch (err) {
      notify(err.message, "error");
      setBusy(false);
    }
  };

  const tab = (value, label) => (
    <button type="button" onClick={() => setChannel(value)} aria-pressed={channel === value} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${channel === value ? "bg-black text-white" : "text-black/60 hover:text-black"}`}>
      {label}
    </button>
  );

  return (
    <Modal title={`Message to ${lead.name}`} onClose={onClose} width="max-w-2xl">
      <div className="space-y-4">
        <div className="flex w-fit rounded-full border border-encode-border p-1">
          {tab("email", "Email")}
          {tab("whatsapp", "WhatsApp")}
        </div>
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          {prospect.website ? (
            <>
              <a href={prospect.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
                Open their website <ExternalLink size={11} />
              </a>{" "}
              first, and change anything below that isn&apos;t true.{" "}
            </>
          ) : (
            <>
              {!prospect.site_state && "Their website hasn't been checked yet, so this draft only asks about it. "}
              Check that they really have no website before sending.{" "}
            </>
          )}
          {prospect.country !== "IN" && "Some countries, such as Germany, need consent before a first marketing message."}
        </p>
        {isEmail && (
          <Field label="Subject">
            <input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className="input !py-2" />
          </Field>
        )}
        <Field label="Message">
          <textarea value={text} onChange={(e) => setDraft({ ...draft, [channel]: e.target.value })} rows={isEmail ? 14 : 9} className="input" />
        </Field>
        {!href && (
          <p className="text-xs text-encode-grey">
            {isEmail ? "There's no email address for this lead." : "WhatsApp needs a phone number with its country code, starting with +."} You can still copy the message.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {href && (
            <a href={href} {...(isEmail ? {} : { target: "_blank", rel: "noreferrer" })} onClick={() => setOpened(true)} className="btn-primary !px-4 !py-2.5">
              {isEmail ? <Mail size={15} /> : <MessageCircle size={15} />} {isEmail ? "Open in email app" : "Open in WhatsApp"}
            </a>
          )}
          <button type="button" onClick={copy} className="btn-secondary !px-4 !py-2.5">
            <Copy size={15} /> Copy
          </button>
          {opened && (
            <button type="button" onClick={log} disabled={busy} className="btn-secondary !px-4 !py-2.5 disabled:opacity-50">
              I sent it, log it
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
