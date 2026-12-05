/**
 * Резолвер для node:test: в src импорты без расширения (`./terrain`),
 * Node умеет только `.ts`. Хук дописывает расширение - тесты гоняют чистый
 * `src/game.ts` без сборки.
 */
import { registerHooks } from 'node:module'

registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('.') || spec.startsWith('/')) {
      try {
        return next(spec, context);
      } catch {
        for (const suffix of ['.ts', '/index.ts']) {
          try { return next(spec + suffix, context); } catch { /* пробуем следующее */ }
        }
      }
    }
    return next(spec, context);
  },
});