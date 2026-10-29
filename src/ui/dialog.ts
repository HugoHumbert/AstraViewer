/** Un choix proposé dans une boîte de dialogue. */
export interface Choice<T extends string> {
  value: T;
  label: string;
  primary?: boolean;
}

/**
 * Boîte de dialogue modale à plusieurs choix (`confirm` n'en offre que deux).
 * Renvoie la valeur choisie, ou null si elle est fermée (Échap).
 */
export function choose<T extends string>(message: string, choices: Choice<T>[]): Promise<T | null> {
  const dialog = document.createElement('dialog');
  dialog.className = 'choose';
  dialog.append(Object.assign(document.createElement('p'), { textContent: message }));
  const row = Object.assign(document.createElement('div'), { className: 'choose-actions' });
  dialog.append(row);
  document.body.append(dialog);
  return new Promise((resolve) => {
    let result: T | null = null;
    for (const c of choices) {
      const b = Object.assign(document.createElement('button'), { textContent: c.label, className: c.primary ? 'primary' : '' });
      b.dataset.choice = c.value;
      b.addEventListener('click', () => {
        result = c.value;
        dialog.close();
      });
      row.append(b);
    }
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.showModal();
    row.querySelector<HTMLButtonElement>('button.primary')?.focus();
  });
}

/**
 * Boîte de dialogue modale avec un champ texte (`prompt` n'existe pas dans l'application de bureau).
 * Renvoie le texte saisi (sans espaces autour, jamais vide), ou null si on annule.
 */
export function askText(message: string, value: string, labels: { ok: string; cancel: string }): Promise<string | null> {
  const dialog = document.createElement('dialog');
  dialog.className = 'choose';
  const form = document.createElement('form');
  form.method = 'dialog';
  form.append(Object.assign(document.createElement('p'), { textContent: message }));
  const input = Object.assign(document.createElement('input'), { value, className: 'ask-input', spellcheck: false });
  const ok = Object.assign(document.createElement('button'), { type: 'submit', className: 'primary', textContent: labels.ok });
  const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: labels.cancel });
  const row = Object.assign(document.createElement('div'), { className: 'choose-actions' });
  row.append(cancel, ok);
  form.append(input, row);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    let result: string | null = null;
    const update = () => (ok.disabled = !input.value.trim());
    input.addEventListener('input', update);
    update();
    form.addEventListener('submit', () => (result = input.value.trim() || null));
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.showModal();
    input.select();
  });
}
