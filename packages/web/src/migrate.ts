// Run before the composables read localStorage. Never overwrite newer data.
try {
  if (!localStorage.getItem('promptree_migrated_v1')) {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('prompt_mama_')) continue;
      const next = key.replace('prompt_mama_', 'promptree_');
      if (localStorage.getItem(next) === null) localStorage.setItem(next, localStorage.getItem(key)!);
    }
    localStorage.setItem('promptree_migrated_v1', '1');
  }
} catch (error) {
  console.warn('Local data migration incomplete', error);
}
