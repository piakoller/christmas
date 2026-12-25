// Abrechnung nach Weihnachten: Ausgaben pro Käufer (erstattet / offen) und Budget pro Beschenktem
// (verbraucht / Rest zum Auszahlen). Ab dem 25.12. für alle sichtbar, vorher nur für Pia und die Eltern.
import { html, useApp, useLoader, useAction, Alert, Avatar, Loading, Empty } from "../ui.js";
import { supabase, check } from "../supabase.js";
import { CONFIG } from "../../config.js";
import { euro } from "../lib/format.js";

export function isSettlementVisible({ me, season, groups }, today = new Date()) {
  const over = today >= new Date(season, 11, 25);
  const isParent = groups.some((g) => g.name === "Eltern" && g.members.includes(me.name));
  return over || me.is_admin || isParent;
}

const sum = (rows) => rows.reduce((s, p) => s + Number(p.actual_price || 0), 0);

export function Settlement() {
  const { me, season, groups, people, profileByName } = useApp();
  const { data, error, loading, reload } = useLoader(async () =>
    check(await supabase.rpc("settlement", { p_season: season }), "Abrechnung konnte nicht geladen werden"), [season]);
  const action = useAction();
  const isParent = groups.some((g) => g.name === "Eltern" && g.members.includes(me.name));
  // Die Eltern zahlen die Erstattungen aus – ihre eigenen Einkäufe müssen also nicht erstattet werden
  const parents = groups.find((g) => g.name === "Eltern")?.members || [];
  const needsRefund = (p) => !parents.includes(p.claimed_by);
  const canTick = (p) => needsRefund(p) && (p.claimed_by === me.name || isParent || me.is_admin);

  if (error) return html`<${Alert} kind="error">${error.message.includes("settlement")
    ? "Die Abrechnung ist noch nicht eingerichtet (SQL-Migration fehlt)." : error.message}<//>`;
  if (loading && !data) return html`<${Loading} />`;

  // Geschenke an die Eltern sind ein Geschenk der Kinder: nicht Teil der Abrechnung, Preis bleibt geheim
  // (die Datenbank lässt sie ebenfalls weg; hier zur Sicherheit auch)
  const rows = data.filter((p) => p.recipient !== "Eltern");
  const bought = rows.filter((p) => p.purchased);
  const open = rows.filter((p) => !p.purchased);
  const total = sum(bought);
  const refundable = bought.filter(needsRefund);
  const toRefund = sum(refundable);
  const paid = sum(refundable.filter((p) => p.reimbursed));

  // Budget: nur Geschenke für einzelne Personen. Familiengeschenke (für W11 oder „Kinder“)
  // werden erstattet, zählen aber für niemanden zum Budget.
  const personNames = new Set(people.map((p) => p.name));
  const familyGifts = bought.filter((p) => !personNames.has(p.recipient));
  const budgetRows = people.map((person) => {
    const gifts = bought.filter((p) => p.recipient === person.name);
    const used = sum(gifts);
    return { person, gifts, used, rest: CONFIG.budgetLimit - used };
  });
  const payout = budgetRows.reduce((s, r) => s + Math.max(0, r.rest), 0);

  const buyers = people.map((person) => {
    const rows = bought.filter((p) => p.claimed_by === person.name);
    const spent = sum(rows);
    const refunded = sum(rows.filter((p) => p.reimbursed));
    return { person, rows, spent, refunded, due: spent - refunded, parent: parents.includes(person.name) };
  }).filter((b) => b.rows.length > 0);

  const tick = (p) => action.run(async () => {
    check(await supabase.rpc("settlement_set_reimbursed", { p_item: p.item_id, p_value: !p.reimbursed }), "Konnte nicht gespeichert werden");
  }).then((ok) => ok && reload());

  const forLabel = (p) => (p.recipient === p.claimed_by ? "für sich selbst" : `für ${p.recipient}`);

  return html`
    <p class="muted" style="margin:.25rem 0 .75rem">Weihnachten ${season} ist vorbei – hier sind alle Käufe offen sichtbar.</p>
    <div class="metrics three">
      <div class="metric"><div class="label">Ausgegeben</div><div class="value">${euro(total)}</div></div>
      <div class="metric"><div class="label">Erstattet</div><div class="value">${euro(paid)}</div></div>
      <div class="metric"><div class="label">Noch erstatten</div><div class="value">${euro(toRefund - paid)}</div></div>
    </div>
    <${Alert} kind="error">${action.error}<//>

    <h3 style="margin:1.25rem 0 .5rem">💸 Ausgaben pro Person</h3>
    ${buyers.length === 0 ? html`<${Empty}>Noch keine Käufe eingetragen.<//>` : html`
      <div class="card settle-wrap"><table class="settle-table">
        <thead><tr><th class="name-col">Wer hat gekauft</th><th>Ausgegeben</th><th>Erstattet</th><th>Offen</th></tr></thead>
        <tbody>${buyers.map((b) => html`<tr key=${b.person.name}>
          <td class="name-col"><span class="row" style="gap:.4rem"><${Avatar} profile=${b.person} size="small" />${b.person.name}</span></td>
          <td>${euro(b.spent)}</td>
          ${b.parent
            ? html`<td colspan="2" class="muted">zahlt selbst</td>`
            : html`<td>${euro(b.refunded)}</td><td class=${b.due > 0 ? "due" : "ok"}>${b.due > 0 ? euro(b.due) : "✓"}</td>`}</tr>`)}
        </tbody>
        <tfoot><tr><td class="name-col">Summe</td><td>${euro(total)}</td><td>${euro(paid)}</td><td>${euro(toRefund - paid)}</td></tr></tfoot>
      </table></div>
      <p class="muted" style="margin:.4rem 0 0;font-size:.85rem">Die Eltern zahlen die Erstattungen aus – ihre eigenen Einkäufe werden nicht erstattet.</p>
      <div class="card list" style="margin-top:.75rem">${buyers.map((b) => html`
        <details class="list-item details-item" key=${b.person.name}>
          <summary><span class="list-title">${b.person.name}</span><span class="muted"> · ${b.rows.length} ${b.rows.length === 1 ? "Kauf" : "Käufe"}</span><span class="price">${euro(b.spent)}</span></summary>
          ${b.rows.map((p) => html`<div class="row between sub-row" key=${p.item_id}>
            <span>${p.item_name} <span class="muted">${forLabel(p)}</span></span>
            <span class="row" style="gap:.5rem">${euro(p.actual_price)}
              ${!needsRefund(p) ? null : canTick(p)
                ? html`<button type="button" class=${`chip ${p.reimbursed ? "on" : ""}`} aria-pressed=${p.reimbursed} disabled=${action.busy}
                    onClick=${() => tick(p)}>${p.reimbursed ? "✓ Erstattet" : "Offen"}</button>`
                : html`<span class="muted">${p.reimbursed ? "✓ Erstattet" : "offen"}</span>`}
            </span></div>`)}
        </details>`)}</div>`}

    <h3 style="margin:1.5rem 0 .25rem">🎯 Budget pro Person</h3>
    <p class="muted" style="margin:0 0 .5rem;font-size:.9rem">Budget ${euro(CONFIG.budgetLimit)} pro Person. Gezählt wird, was für die Person gekauft wurde
      (auch Selbstgekauftes). Familiengeschenke zählen nicht zum Budget. Der Rest kann ausgezahlt werden.</p>
    <div class="card settle-wrap"><table class="settle-table">
      <thead><tr><th class="name-col">Für wen</th><th>Verbraucht</th><th>Rest</th></tr></thead>
      <tbody>${budgetRows.map((r) => html`<tr key=${r.person.name}>
        <td class="name-col"><span class="row" style="gap:.4rem"><${Avatar} profile=${r.person} size="small" />${r.person.name}</span>
          <div class="bar"><div style=${{ width: `${Math.min(100, (r.used / CONFIG.budgetLimit) * 100)}%`, background: r.rest < 0 ? "var(--red)" : "#3B8F5A" }}></div></div></td>
        <td>${euro(r.used)}</td>
        <td class=${r.rest < 0 ? "due" : ""}>${euro(r.rest)}</td></tr>`)}
      </tbody>
      <tfoot><tr><td class="name-col">Auszahlung gesamt</td><td></td><td>${euro(payout)}</td></tr></tfoot>
    </table></div>
    <div class="card list" style="margin-top:.75rem">${budgetRows.filter((r) => r.gifts.length).map((r) => html`
      <details class="list-item details-item" key=${r.person.name}>
        <summary><span class="list-title">${r.person.name}</span><span class="muted"> · ${r.gifts.length} ${r.gifts.length === 1 ? "Geschenk" : "Geschenke"}</span><span class="price">${euro(r.used)}</span></summary>
        ${r.gifts.map((g) => html`<div class="row between sub-row" key=${g.item_id}>
          <span>${g.item_name} <span class="muted">von ${g.claimed_by === r.person.name ? "sich selbst" : g.claimed_by}</span></span>
          <span>${euro(g.actual_price)}</span></div>`)}
      </details>`)}
      ${familyGifts.length > 0 && html`<details class="list-item details-item">
        <summary><span class="list-title">🏠 Familiengeschenke</span><span class="muted"> · ohne Budget</span><span class="price">${euro(sum(familyGifts))}</span></summary>
        ${familyGifts.map((g) => html`<div class="row between sub-row" key=${g.item_id}>
          <span>${g.item_name} <span class="muted">für ${g.recipient}, von ${g.claimed_by}</span></span>
          <span>${euro(g.actual_price)}</span></div>`)}
      </details>`}</div>

    ${open.length > 0 && html`
      <h3 style="margin:1.5rem 0 .25rem">⚠️ Noch ohne Preis</h3>
      <p class="muted" style="margin:0 0 .5rem;font-size:.9rem">Diese Geschenke wurden übernommen, aber nie als gekauft markiert. Sie fehlen in der Abrechnung.</p>
      <div class="card list">${open.map((p) => html`<div class="list-item" key=${p.item_id}><div class="list-main">
        <div class="list-title">${p.item_name}</div>
        <div class="list-meta"><span class="muted">${p.claimed_by} ${forLabel(p)}</span></div></div></div>`)}</div>`}`;
}
