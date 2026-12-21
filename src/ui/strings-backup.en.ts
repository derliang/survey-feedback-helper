// 英文版：預設值（三層設定）與備份還原畫面。鍵與 strings-backup.ts 完全一致（測試會比對）。
import type { backupStrings, defaultsStrings } from './strings-backup';

type Widen<T> = T extends string ? string : T extends (...a: infer A) => infer R ? (...a: A) => R : { [K in keyof T]: Widen<T[K]> };

export const defaultsStringsEn: Widen<typeof defaultsStrings> = {
  title: 'Default output settings',
  intro: 'Output settings are applied in the order "global defaults → survey type → this output"; when a field is set in a later layer, the later layer\'s value is used. Changes made for this output apply only once and are not saved.',
  scopeLabel: 'Applies to',
  layers: { global: 'Global defaults', kind: 'Survey type', run: 'This output' },
  sources: { default: 'Built-in default', global: 'Global defaults', kind: 'Survey-type template', run: 'This output' },
  kinds: { feedback: 'Presentation feedback', opinion: 'Opinion survey', vote: 'Election' },
  runNote: 'This layer only applies to this one output and is not saved.',
  revert: 'Change back to the previous layer’s value',
  custom: 'Customized',
  inherit: 'Inherited from',
  allDefault: 'Fields without a "Customized" tag use the built-in default.',
  fields: {
    school: 'School name',
    filenameRule: 'File name rule',
    keywords: 'Keyword alerts (separate with commas)',
  },
  toggles: {
    deidentify: 'Replace names with codes',
    showOthersNames: 'Show other people’s names',
    showRawComments: 'Include original comments',
    showClassCompare: 'Show class comparison',
  },
  versionLabel: 'Default audience',
  versions: { teacher: 'Teacher version', student: 'Student version', parent: 'Parent version' },
  on: 'On',
  off: 'Off',
};

export const backupStringsEn: Widen<typeof backupStrings> = {
  title: 'Backup and restore',
  hasTitle: 'The backup file contains: ',
  has: 'survey settings, roster matches, review progress, settings of every layer, my templates, individual student versions, images.',
  notTitle: 'The backup file does not contain: ',
  not: 'built-in templates and the original Excel files with the answers; back up the original survey separately if you need to keep it.',
  warn: 'The backup may contain student names and rosters. Keep, send and delete it according to your school’s privacy rules, and do not upload it to unapproved public places.',
  make: 'Download all settings and templates backup',
  makeTouch: 'Save full backup to a file',
  pick: 'Import a backup file and choose how to restore it',
  summaryTitle: 'What is in this backup (nothing has been changed yet)',
  summary: (b) => `${b.surveys} survey setting(s), ${b.rosters} roster(s), ${b.templates} of my templates, ${b.overrides} individual student version(s), ${b.settingLayers} setting field(s), ${b.images} image(s).`,
  migrated: 'This is an old (version 1) backup. It will be converted to the new format when restored, and the converted data may not open in older versions of the app. Keep the original backup file first.',
  skipped: (n) => `${n} template(s) were damaged and skipped.`,
  modeTitle: 'How to restore',
  merge: 'Only add what is missing now',
  mergeNote: 'When merging, what you have now is kept and only items that are missing now are added.',
  replace: 'Replace current data with the backup',
  replaceNote: 'When replacing, your current settings and templates are overwritten by the backup; the app downloads a backup of your current data first, so check that it was really saved before you continue.',
  go: 'Restore',
  goReplace: 'Replace and restore',
  cancel: 'Cancel',
  done: 'Restored.',
  doneReplace: 'Restored, and a backup of the previous data was downloaded first.',
  loading: 'Reading templates; backup and restore are available once done…',
  bad: 'The backup file cannot be read. Check that it was made by this app, or download the backup again.',
};
