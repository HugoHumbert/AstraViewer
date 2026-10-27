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
