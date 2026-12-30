import { TranslationKeys } from './keys';

export const uk: Record<TranslationKeys, string> = {
  [TranslationKeys.CHAT_WELCOME_MESSAGE]: `Привіт! Я твій особистий помічник з рекомендацій фільмів та серіалів. Я можу допомогти тобі знайти новий контент на основі твоїх списків IMDb та уподобань.

Ти можеш запитати мене про щось на зразок:
- "Порекомендуй мені щось схоже на Початок"
- "Які є хороші науково-фантастичні фільми?"
- "Хочу подивитися комедійний серіал"
- "Запропонуй фільми на основі мого списку перегляду"

Що ти хочеш подивитися сьогодні?`,
  [TranslationKeys.OTP_EMAIL_BODY]:
    'Ваш код підтвердження: {code}. Код дійсний 10 хвилин.',
  [TranslationKeys.OTP_EMAIL_SUBJECT_EMAIL_VERIFICATION]: 'Підтвердження email',
  [TranslationKeys.OTP_EMAIL_SUBJECT_RESET_PASSWORD]: 'Скидання пароля',
  [TranslationKeys.OTP_SENT_RESPONSE]:
    'Ми надіслали вам email з кодом підтвердження',
  [TranslationKeys.ERROR_EMAIL_TAKEN]: 'Цей email вже зайнятий',
  [TranslationKeys.ERROR_INVALID_CREDENTIALS]: 'Невірні дані для входу',
  [TranslationKeys.PASSWORD_RESET_EMAIL_SUBJECT]: 'Скидання пароля',
  [TranslationKeys.PASSWORD_RESET_EMAIL_SENT]:
    'Ми надіслали вам email з кодом для скидання пароля',
  [TranslationKeys.ERROR_AUTHORIZATION_FAILED]: 'Авторизація не вдалась',
  [TranslationKeys.ERROR_SESSION_NOT_FOUND]: 'Сесію не знайдено',
  [TranslationKeys.ERROR_INVALID_TOKEN]: 'Ваш токен закінчився або є недійсним',
  [TranslationKeys.ERROR_RECOMMENDATIONS_FAILED]:
    'Виникла помилка під час генерації рекомендацій. Будь ласка, спробуйте ще раз.',
  [TranslationKeys.CHAT_RECOMMENDATIONS_DEFAULT_TEXT]:
    'Ось кілька рекомендацій для тебе.',
  [TranslationKeys.ERROR_CSV_EMPTY]: 'CSV файл порожній',
  [TranslationKeys.ERROR_EMAIL_SEND_FAILED]: 'Не вдалось надіслати email',
  [TranslationKeys.VALIDATION_FAILED]: 'Помилка валідації. {details}',
  [TranslationKeys.VALIDATION_FAILED_ROWS]:
    'Помилка валідації щонайменше у {count} рядках. Перші помилки - {details}. Будь ласка, виправте помилки та спробуйте знову.',
  [TranslationKeys.ERROR_LIST_NOT_FOUND]: 'Список з ID {id} не знайдено',
  [TranslationKeys.ERROR_PREFERENCE_NOT_FOUND]:
    'Вподобання з ID {id} не знайдено',
  [TranslationKeys.ERROR_LIST_UPDATE_EMPTY]:
    'Вкажіть нову назву списку або CSV файл',
  [TranslationKeys.ERROR_LIST_FILE_NO_TITLES]:
    'У файлі немає фільмів або серіалів',
  [TranslationKeys.ERROR_LIST_STILL_PROCESSING]:
    'Список ще обробляється. Будь ласка, спробуйте пізніше.',
  [TranslationKeys.ERROR_LIST_PROCESSING_FAILED]:
    'Помилка обробки списку: {error}',
  [TranslationKeys.ERROR_OTP_RESEND_WAIT]:
    'Будь ласка, зачекайте {seconds} секунд перед повторним надсиланням OTP',
  [TranslationKeys.ERROR_OTP_INVALID_OR_EXPIRED]:
    'OTP недійсний або прострочений',
  [TranslationKeys.ERROR_OTP_TOO_MANY_ATTEMPTS]:
    'Забагато невдалих спроб. Будь ласка, запросіть новий код',
  [TranslationKeys.ERROR_ACCESS_DENIED]: 'Доступ заборонено',
  [TranslationKeys.ERROR_TOKEN_INVALID_OR_EXPIRED]:
    'Токен недійсний або прострочений',
  [TranslationKeys.ERROR_MOVIES_FETCH_FAILED]: 'Не вдалось отримати фільми',
  [TranslationKeys.ERROR_MOVIE_NOT_FOUND]: 'Фільм не знайдено',
  [TranslationKeys.ERROR_MOVIE_DETAILS_FETCH_FAILED]:
    'Не вдалось отримати деталі фільму',
  [TranslationKeys.ERROR_TV_SHOW_NOT_FOUND]: 'Серіал не знайдено',
  [TranslationKeys.ERROR_TV_SHOW_DETAILS_FETCH_FAILED]:
    'Не вдалось отримати деталі серіалу',
  [TranslationKeys.ERROR_PERSON_NOT_FOUND]: 'Персону не знайдено',
  [TranslationKeys.ERROR_PERSON_FETCH_FAILED]: 'Не вдалось отримати персону',
  [TranslationKeys.ERROR_SEARCH_FAILED]: 'Помилка пошуку',
  [TranslationKeys.ERROR_TMDB_REQUEST_FAILED]:
    'Не вдалося отримати дані з TMDB',
  [TranslationKeys.ERROR_USER_NOT_FOUND]: 'Користувача не знайдено',
  [TranslationKeys.ERROR_AI_SERVICE_UNAVAILABLE]:
    'Служба штучного інтелекту тимчасово недоступна. Будь ласка, спробуйте пізніше.',
  [TranslationKeys.ERROR_AI_RESPONSE_PARSE_FAILED]:
    'Не вдалось обробити рекомендації. Будь ласка, спробуйте ще раз.',
  [TranslationKeys.ERROR_AI_RATE_LIMIT]:
    'Забагато запитів до служби штучного інтелекту. Будь ласка, спробуйте пізніше.',
  [TranslationKeys.ERROR_AI_DAILY_QUOTA]:
    'Денний ліміт запитів до ШІ вичерпано. Будь ласка, спробуйте завтра.',
  [TranslationKeys.ERROR_AI_SAFETY_BLOCK]:
    'Запит не може бути оброблений через обмеження безпеки. Будь ласка, змініть формулювання та спробуйте ще раз.',
  [TranslationKeys.ERROR_AI_UNEXPECTED_ERROR]:
    'Неочікувана помилка сталася при отриманні відповіді від ШІ.',
  [TranslationKeys.ERROR_AI_STEP_LIMIT]:
    'Не вдалося завершити пошук цього разу. Спробуйте ще раз або уточніть запит.',
  [TranslationKeys.ERROR_CSV_NO_FILE]: 'Файл не надано',
  [TranslationKeys.ERROR_CSV_INVALID_EXTENSION]:
    'Невірне розширення файлу. Очікується .csv, але отримано {extension}',
  [TranslationKeys.ERROR_CSV_INVALID_MIME_TYPE]:
    'Невірний MIME-тип. Очікується CSV, але отримано {mimeType}',
  [TranslationKeys.ERROR_CSV_FILE_EMPTY]: 'Файл порожній',
};
