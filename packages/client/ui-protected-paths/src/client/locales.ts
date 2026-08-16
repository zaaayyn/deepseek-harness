/** `settings.protected-paths` namespace dictionaries (the row's copy). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'title': '受保护路径',
  'description': '添加到这里的路径，write / edit 等文件操作将无法修改其下的文件。',
  'empty': '（尚未添加任何受保护路径）',
  'placeholder': '输入要保护的目录或文件路径',
  'add': '添加',
  'remove': '移除',
} satisfies Record<string, string>

/** The settings.protected-paths namespace key union. */
export type ProtectedPathsKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'title': 'Protected paths',
  'description': 'Files under paths added here cannot be modified by write or edit operations.',
  'empty': '(No protected paths yet)',
  'placeholder': 'Enter a directory or file path to protect',
  'add': 'Add',
  'remove': 'Remove',
} satisfies Record<ProtectedPathsKey, string>
