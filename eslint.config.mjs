import hooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import ts from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['docs/', 'test-results/', 'playwright-report/']),
  ts.configs.recommendedTypeChecked,
  ts.configs.strict,
  { languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.mjs'] }, tsconfigRootDir: import.meta.dirname } } },
  // Interfaces here use the short method form, and none of those methods use `this`.
  { rules: { '@typescript-eslint/unbound-method': 'off', '@typescript-eslint/require-await': 'off' } },
  { files: ['src/ui/**'], ...hooks.configs.flat.recommended },
  { files: ['**/*.mjs'], extends: [ts.configs.disableTypeChecked] },
])
