# رفع «أبو ياسر للغذائية» على Cloudflare Workers + D1 (مجاني 100% للأبد)

## الخطوات (مرة واحدة فقط):

1. افتح موجّه الأوامر (CMD) داخل مجلد `grain-shop-cf`، وسجّل الدخول لحسابك في Cloudflare:
   ```cmd
   npx wrangler login
   ```
2. أنشئ قاعدة بيانات D1:
   ```cmd
   npx wrangler d1 create abu-yasser-db
   ```
   - راح يطلع لك سطر فيه `database_id = "..."`. انسخ الرقم وضعه في ملف `wrangler.toml` مكان `REPLACE_WITH_YOUR_DATABASE_ID`.
3. أنشئ جدول البيانات في D1:
   ```cmd
   npx wrangler d1 execute abu-yasser-db --remote --file=schema.sql
   ```
4. ارفع البرنامج:
   ```cmd
   npx wrangler deploy
   ```

## النتيجة:
راح يعطيك رابطاً دائماً مثل: `https://abu-yasser-shop.<your-name>.workers.dev`
- **للكاونتر والبيع:** افتح الرابط العادي.
- **للمتابعة من التلفون (قراءة فقط):** افتح نفس الرابط مع `/?mode=view`.
- يشتغل **24 ساعة** حتى لو كمبيوتر الكاونتر مطفّي تماماً!
