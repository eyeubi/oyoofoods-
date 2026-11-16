import type { Language } from './I18nProvider';

/**
 * Urdu for the English messages that reach the apps from outside the dictionaries: database errors
 * (`raise exception` texts and checkout problems), Supabase Auth errors mapped in `@oyoo/api-client`,
 * and client-side validation. Keys are the English text without a final full stop.
 * Messages only administrators see are left out: the admin dashboard is English.
 */
const EXACT: Record<string, string> = {
  // General
  'Something went wrong. Please try again': 'کچھ غلط ہو گیا۔ دوبارہ کوشش کریں۔',
  'Network error. Check your connection and try again':
    'نیٹ ورک کا مسئلہ۔ اپنا انٹرنیٹ چیک کر کے دوبارہ کوشش کریں۔',
  'The connection is too slow. Please try again': 'انٹرنیٹ بہت سست ہے۔ دوبارہ کوشش کریں۔',
  'Only the owner or a manager can change deals': 'ڈیل صرف مالک یا مینیجر بدل سکتا ہے۔',
  'A deal must be 5 to 50 percent off, in whole percent':
    'ڈیل میں 5 سے 50 فیصد تک پورے فیصد کی رعایت ہو سکتی ہے۔',
  'Choose an end time in the future': 'ختم ہونے کا وقت آگے کا منتخب کریں۔',
  'Oyoo Foods has turned off deals for this restaurant. Please contact support':
    'Oyoo Foods نے اس ریسٹورنٹ کی ڈیلز بند کر دی ہیں۔ براہ کرم سپورٹ سے رابطہ کریں۔',
  'End busy mode before changing the preparation time':
    'تیاری کا وقت بدلنے سے پہلے مصروف موڈ ختم کریں۔',
  'Choose 10, 20 or 30 extra minutes for 30, 60 or 120 minutes':
    '30، 60 یا 120 منٹ کے لیے 10، 20 یا 30 اضافی منٹ منتخب کریں۔',
  'Problems can be reported up to 48 hours after delivery':
    'مسئلہ ڈیلیوری کے 48 گھنٹے کے اندر رپورٹ کیا جا سکتا ہے۔',
  'Choose what went wrong': 'بتائیں کیا غلط ہوا۔',
  'Choose the items that were missing or wrong': 'جو آئٹمز کم یا غلط تھے وہ منتخب کریں۔',
  'Choose items from this order and how many': 'اس آرڈر کے آئٹمز اور ان کی تعداد منتخب کریں۔',
  'A problem has already been reported for this order': 'اس آرڈر کا مسئلہ پہلے ہی رپورٹ ہو چکا ہے۔',
  'Describe the problem (up to 1000 characters)': 'مسئلہ بیان کریں (زیادہ سے زیادہ 1000 حروف)۔',
  'The restaurant did not respond in time': 'ریسٹورنٹ نے وقت پر جواب نہیں دیا۔',
  'A tip must be whole rupees, up to Rs 1,000':
    'ٹپ پورے روپوں میں اور زیادہ سے زیادہ 1,000 روپے ہو سکتی ہے۔',
  'Too many attempts. Please wait a moment and try again':
    'بہت زیادہ کوششیں۔ تھوڑی دیر رک کر دوبارہ کوشش کریں۔',
  'Too many requests. Please wait a little and try again':
    'بہت زیادہ درخواستیں۔ تھوڑی دیر رک کر دوبارہ کوشش کریں۔',
  'Invalid input': 'درج کی گئی معلومات درست نہیں۔',
  'Not authenticated': 'براہ کرم سائن ان کریں۔',
  'Please sign in': 'براہ کرم سائن ان کریں۔',
  'Please sign in to continue': 'جاری رکھنے کے لیے سائن ان کریں۔',
  'Please sign in to contact support': 'سپورٹ سے رابطے کے لیے سائن ان کریں۔',
  'Account is not active': 'یہ اکاؤنٹ فعال نہیں ہے۔',
  'Profile not found': 'پروفائل نہیں ملا۔',
  'User not found': 'صارف نہیں ملا۔',

  // Sign-in and account
  'Incorrect email or password': 'ای میل یا پاس ورڈ غلط ہے۔',
  'Please verify your email address before signing in':
    'سائن ان سے پہلے اپنا ای میل ایڈریس تصدیق کریں۔',
  'An account with this email already exists': 'اس ای میل سے اکاؤنٹ پہلے سے موجود ہے۔',
  'Your session has expired. Please sign in again':
    'آپ کا سیشن ختم ہو گیا ہے۔ دوبارہ سائن ان کریں۔',
  'Enter a valid email address': 'درست ای میل ایڈریس درج کریں۔',
  'Enter the phone number in international format, e.g. +923001234567':
    'فون نمبر بین الاقوامی انداز میں لکھیں، مثلاً +923001234567',
  'Password must be at least 8 characters': 'پاس ورڈ کم از کم 8 حروف کا ہونا چاہیے۔',
  'Password must be at most 72 characters': 'پاس ورڈ زیادہ سے زیادہ 72 حروف کا ہو سکتا ہے۔',
  'Password must contain a letter': 'پاس ورڈ میں کم از کم ایک حرف ہونا چاہیے۔',
  'Password must contain a number': 'پاس ورڈ میں کم از کم ایک ہندسہ ہونا چاہیے۔',
  'Enter your full name': 'اپنا پورا نام لکھیں۔',
  'Enter your password': 'اپنا پاس ورڈ لکھیں۔',
  'Type DELETE to confirm': 'تصدیق کے لیے DELETE لکھیں۔',
  'Finish your current delivery before deleting your account':
    'اکاؤنٹ ختم کرنے سے پہلے موجودہ ڈیلیوری مکمل کریں۔',
  'You have an order in progress. You can delete your account once it is finished':
    'آپ کا ایک آرڈر جاری ہے۔ اس کے مکمل ہونے کے بعد آپ اکاؤنٹ ختم کر سکتے ہیں۔',
  'You own a restaurant. Contact support to transfer or close it before deleting your account':
    'آپ ایک ریسٹورنٹ کے مالک ہیں۔ اکاؤنٹ ختم کرنے سے پہلے سپورٹ سے رابطہ کر کے اسے منتقل یا بند کروائیں۔',
  'A refund for you is still being processed. Please wait until it is complete':
    'آپ کی ایک رقم واپسی ابھی جاری ہے۔ اس کے مکمل ہونے تک انتظار کریں۔',
  'Administrator accounts are removed by another administrator':
    'ایڈمن اکاؤنٹ کوئی دوسرا ایڈمن ہی ختم کر سکتا ہے۔',
  'A customer account is required': 'اس کے لیے کسٹمر اکاؤنٹ ضروری ہے۔',

  // Checkout and orders
  'Your cart is empty': 'آپ کی ٹوکری خالی ہے۔',
  'Too many items in one order': 'ایک آرڈر میں بہت زیادہ آئٹمز ہیں۔',
  'Quantity must be between 1 and 50': 'تعداد 1 سے 50 کے درمیان ہونی چاہیے۔',
  'An item in your cart is no longer on the menu': 'آپ کی ٹوکری کا ایک آئٹم اب مینو میں نہیں ہے۔',
  'Choose one of your saved delivery addresses': 'اپنے محفوظ کیے گئے پتوں میں سے ایک منتخب کریں۔',
  'This restaurant is not available': 'یہ ریسٹورنٹ دستیاب نہیں ہے۔',
  'This restaurant has a minimum order amount': 'اس ریسٹورنٹ کی کم از کم آرڈر رقم ہے۔',
  'Add more items to use this promo code': 'یہ پرومو کوڈ استعمال کرنے کے لیے مزید آئٹمز شامل کریں۔',
  'This promo code has been fully redeemed': 'یہ پرومو کوڈ مکمل طور پر استعمال ہو چکا ہے۔',
  'This promo code is not valid for this order': 'یہ پرومو کوڈ اس آرڈر کے لیے درست نہیں۔',
  'You have already used this promo code': 'آپ یہ پرومو کوڈ پہلے استعمال کر چکے ہیں۔',
  'Choose a delivery time between 45 minutes and 7 days from now':
    'ابھی سے 45 منٹ اور 7 دن کے درمیان ڈیلیوری کا وقت منتخب کریں۔',
  'The restaurant is closed at that time. Choose another time':
    'اس وقت ریسٹورنٹ بند ہوگا۔ کوئی اور وقت منتخب کریں۔',
  'Too many orders in a short time. Please wait a few minutes':
    'کم وقت میں بہت زیادہ آرڈرز۔ چند منٹ انتظار کریں۔',
  'Cash on delivery is not available right now': 'کیش آن ڈیلیوری ابھی دستیاب نہیں ہے۔',
  'Online payment is not available yet. Please choose cash on delivery':
    'آن لائن ادائیگی ابھی دستیاب نہیں۔ کیش آن ڈیلیوری منتخب کریں۔',
  'Nothing to pay online for this order; choose cash on delivery':
    'اس آرڈر کی آن لائن ادائیگی کی ضرورت نہیں؛ کیش آن ڈیلیوری منتخب کریں۔',
  'The time to pay for this order has run out': 'اس آرڈر کی ادائیگی کا وقت ختم ہو گیا ہے۔',
  'This order no longer needs payment': 'اس آرڈر کی اب ادائیگی کی ضرورت نہیں۔',
  'This order is paid in cash': 'اس آرڈر کی ادائیگی کیش میں ہے۔',
  'No pending payment for this order': 'اس آرڈر کی کوئی ادائیگی باقی نہیں۔',
  'Payment is not pending': 'کوئی ادائیگی باقی نہیں۔',
  'Delivery instructions are too long': 'ڈیلیوری کی ہدایات بہت لمبی ہیں۔',
  'The cancellation window has passed; please contact support':
    'آرڈر منسوخ کرنے کا وقت گزر چکا ہے؛ سپورٹ سے رابطہ کریں۔',
  'Order not found': 'آرڈر نہیں ملا۔',
  'Store not found': 'ریسٹورنٹ نہیں ملا۔',
  'Product not found': 'آئٹم نہیں ملا۔',
  'Invalid location': 'مقام درست نہیں۔',

  // Reviews
  'Ratings are 1 to 5 stars': 'ریٹنگ 1 سے 5 ستاروں تک ہوتی ہے۔',
  'Comments can be up to 1000 characters': 'تبصرہ زیادہ سے زیادہ 1000 حروف کا ہو سکتا ہے۔',
  'Reviews can be left up to 14 days after delivery':
    'ریویو ڈیلیوری کے 14 دن کے اندر دیا جا سکتا ہے۔',
  'You can rate an order once it has been delivered': 'آرڈر پہنچنے کے بعد ہی ریٹنگ دی جا سکتی ہے۔',
  'You have already reviewed this order': 'آپ اس آرڈر کا ریویو پہلے دے چکے ہیں۔',
  'Replies are 1 to 1000 characters': 'جواب 1 سے 1000 حروف کا ہو سکتا ہے۔',
  'Review not found': 'ریویو نہیں ملا۔',

  // Support
  'Choose a topic': 'موضوع منتخب کریں۔',
  'Subject must be 3–150 characters': 'عنوان 3 سے 150 حروف کا ہونا چاہیے۔',
  'Describe the problem (up to 5000 characters)': 'مسئلہ بیان کریں (زیادہ سے زیادہ 5000 حروف)۔',
  'Write a message': 'پیغام لکھیں۔',

  // Order chat
  'Messages are 1 to 500 characters': 'پیغام 1 سے 500 حروف کا ہو سکتا ہے۔',
  'Chat is open only while a rider is delivering this order':
    'چیٹ صرف اس وقت کھلی ہوتی ہے جب رائیڈر یہ آرڈر پہنچا رہا ہو۔',

  // Uploads
  'File is too large (max 10 MB)': 'فائل بہت بڑی ہے (زیادہ سے زیادہ 10 MB)۔',
  'Image is too large (max 5 MB)': 'تصویر بہت بڑی ہے (زیادہ سے زیادہ 5 MB)۔',
  'Upload a JPEG, PNG or PDF file': 'JPEG، PNG یا PDF فائل اپ لوڈ کریں۔',
  'Images must be uploaded through Oyoo Foods': 'تصاویر Oyoo Foods کے ذریعے ہی اپ لوڈ کریں۔',
  'Document not found': 'دستاویز نہیں ملی۔',

  // Restaurant
  'Merchant role required': 'اس کے لیے ریسٹورنٹ اکاؤنٹ ضروری ہے۔',
  'You do not have permission to change this store': 'آپ کو اس ریسٹورنٹ میں تبدیلی کی اجازت نہیں۔',
  'Store limit reached': 'ریسٹورنٹس کی حد پوری ہو چکی ہے۔',
  'Enter a category name': 'زمرے کا نام لکھیں۔',
  'That category already exists': 'یہ زمرہ پہلے سے موجود ہے۔',
  'Unknown menu category': 'مینو کا زمرہ نہیں ملا۔',
  'Enter a product name': 'آئٹم کا نام لکھیں۔',
  'Enter a valid price': 'درست قیمت لکھیں۔',
  'Each option needs a name and a valid price': 'ہر آپشن کا نام اور درست قیمت ضروری ہے۔',
  'Each extra needs a name and a valid price': 'ہر ایکسٹرا کا نام اور درست قیمت ضروری ہے۔',
  'Each extras group needs a name and valid min/max choices':
    'ہر ایکسٹرا گروپ کا نام اور درست کم از کم/زیادہ سے زیادہ انتخاب ضروری ہے۔',
  'Option does not belong to this product': 'یہ آپشن اس آئٹم کا نہیں۔',
  'Extras group does not belong to this product': 'یہ ایکسٹرا گروپ اس آئٹم کا نہیں۔',
  'Extra does not belong to this group': 'یہ ایکسٹرا اس گروپ کا نہیں۔',
  'Invalid opening hours': 'اوقات کار درست نہیں۔',
  'Opening hours must use HH:MM times and days 0–6':
    'اوقات کار HH:MM انداز میں اور دن 0 سے 6 تک ہونے چاہییں۔',
  'Preparation time must be between 1 and 180 minutes':
    'تیاری کا وقت 1 سے 180 منٹ کے درمیان ہونا چاہیے۔',
  'A reason is required': 'وجہ لکھنا ضروری ہے۔',
  'Only the store owner can change the team': 'ٹیم میں تبدیلی صرف ریسٹورنٹ کا مالک کر سکتا ہے۔',
  'Only the store owner can invite team members': 'ٹیم ممبرز کو صرف ریسٹورنٹ کا مالک بلا سکتا ہے۔',
  'Choose manager or staff': 'مینیجر یا اسٹاف منتخب کریں۔',
  'Owners cannot be changed here': 'مالک کو یہاں تبدیل نہیں کیا جا سکتا۔',
  'You cannot change your own membership': 'آپ اپنی رکنیت خود تبدیل نہیں کر سکتے۔',
  'That person is already on your team': 'یہ شخص پہلے سے آپ کی ٹیم میں ہے۔',
  'Team member not found': 'ٹیم ممبر نہیں ملا۔',
  'Invitation not found': 'دعوت نامہ نہیں ملا۔',
  'This invitation is no longer valid': 'یہ دعوت نامہ اب درست نہیں۔',

  // Rider
  'Only approved riders can do this': 'یہ کام صرف منظور شدہ رائیڈر کر سکتے ہیں۔',
  'Add your vehicle details before going online':
    'آن لائن ہونے سے پہلے اپنی گاڑی کی تفصیل درج کریں۔',
  'Your location is needed to go online': 'آن لائن ہونے کے لیے آپ کا مقام ضروری ہے۔',
  'Location is only shared while you are online or delivering':
    'مقام صرف آن لائن ہونے یا ڈیلیوری کے دوران شیئر ہوتا ہے۔',
  'Finish your current delivery first': 'پہلے موجودہ ڈیلیوری مکمل کریں۔',
  'Offer not found': 'پیشکش نہیں ملی۔',
  'This offer has expired': 'اس پیشکش کا وقت ختم ہو گیا ہے۔',
  'This offer is no longer available': 'یہ پیشکش اب دستیاب نہیں۔',
  'Delivery not found': 'ڈیلیوری نہیں ملی۔',
  'You have already arrived at the restaurant': 'آپ پہلے ہی ریسٹورنٹ پہنچ چکے ہیں۔',
  'The restaurant has not marked this order ready yet': 'ریسٹورنٹ نے ابھی یہ آرڈر تیار نہیں کیا۔',
  'Start the trip before marking arrival': 'پہنچنے کا بتانے سے پہلے سفر شروع کریں۔',
  'Start the trip before completing the delivery': 'ڈیلیوری مکمل کرنے سے پہلے سفر شروع کریں۔',
  'A picked-up order cannot be released; report a problem instead':
    'اٹھایا ہوا آرڈر چھوڑا نہیں جا سکتا؛ اس کی بجائے مسئلہ رپورٹ کریں۔',
  'Only a picked-up delivery can be reported as failed':
    'صرف اٹھائی گئی ڈیلیوری ناکام رپورٹ ہو سکتی ہے۔',
  'This order has no delivery code; contact support':
    'اس آرڈر کا ڈیلیوری کوڈ نہیں؛ سپورٹ سے رابطہ کریں۔',
  'Choose your vehicle type': 'اپنی گاڑی کی قسم منتخب کریں۔',
  'Enter your plate number': 'اپنی نمبر پلیٹ لکھیں۔',
  'Plate number is too long': 'نمبر پلیٹ بہت لمبی ہے۔',
  'Use letters, numbers, spaces or dashes': 'صرف حروف، ہندسے، اسپیس یا ڈیش استعمال کریں۔',
};

/** Messages with a value (names, numbers) inside. */
const PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^(.+) is closed right now$/, (m) => `${m[1]} اس وقت بند ہے۔`],
  [/^(.+) does not deliver to this address$/, (m) => `${m[1]} اس پتے پر ڈیلیور نہیں کرتا۔`],
  [/^(.+) is currently unavailable$/, (m) => `${m[1]} اس وقت دستیاب نہیں۔`],
  [/^Only (\d+) left of (.+)$/, (m) => `${m[2]} کے صرف ${m[1]} باقی ہیں۔`],
  [/^Choose an option for (.+)$/, (m) => `${m[1]} کے لیے ایک آپشن منتخب کریں۔`],
  [/^Choose an available option for (.+)$/, (m) => `${m[1]} کے لیے دستیاب آپشن منتخب کریں۔`],
  [/^Some extras for (.+) are unavailable$/, (m) => `${m[1]} کے کچھ ایکسٹرا دستیاب نہیں۔`],
  [
    /^Choose (\d+(?:–\d+)?) for "(.+)" \((.+)\)$/,
    (m) => `"${m[2]}" (${m[3]}) کے لیے ${m[1]} منتخب کریں۔`,
  ],
];

/** The Urdu version of a known English message; anything else is returned unchanged. */
export function localizeMessage(text: string, language: Language): string {
  if (language !== 'ur' || !text) return text;
  const key = text.trim().replace(/\.$/, '');
  const exact = EXACT[key];
  if (exact) return exact;
  for (const [pattern, render] of PATTERNS) {
    const m = key.match(pattern);
    if (m) return render(m);
  }
  return text;
}
