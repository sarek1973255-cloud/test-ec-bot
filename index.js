require("dotenv").config();
const { Telegraf, Markup } = require("telegraf");
const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const PAYMENT_CARD = process.env.PAYMENT_CARD || "8800 0000 0000 0000";
const ADMIN_GROUP_ID = process.env.ADMIN_GROUP_ID || "";
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "SardikS";
const DATA_FILE = path.join(__dirname, "bot-data.json");
const FREE_LIMIT = 10;

const PLANS = {
  plan_30: { tests: 30, price: 30, uzs: 365000 },
  plan_60: { tests: 60, price: 50, uzs: 609000 },
  plan_90: { tests: 90, price: 70, uzs: 852000 },
};

if (!BOT_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN yo'q");
if (!OPENAI_API_KEY) throw new Error("OPENAI_API_KEY yo'q");

const bot = new Telegraf(BOT_TOKEN);
const openai = new OpenAI({ apiKey: OPENAI_API_KEY });

function loadData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    }
  } catch {}
  return { users: {} };
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

const store = loadData();

function getUser(id) {
  const key = String(id);
  if (!store.users[key]) {
    store.users[key] = {
      lang: "uz",
      usedTests: 0,
      paidTests: 0,
      createdAt: new Date().toISOString(),
    };
    saveData(store);
  }
  return store.users[key];
}

function save() {
  saveData(store);
}

function isAdmin(ctx) {
  return ctx.from?.username === ADMIN_USERNAME;
}

function remainingTests(user) {
  return user.paidTests > 0 ? user.paidTests : Math.max(0, FREE_LIMIT - user.usedTests);
}

function canUseTest(user) {
  return user.paidTests > 0 || user.usedTests < FREE_LIMIT;
}

function consumeTest(user) {
  if (user.paidTests > 0) user.paidTests -= 1;
  else user.usedTests += 1;
  save();
}

function mainKeyboard() {
  return Markup.keyboard([
    ["📊 Limit", "💳 Tariflar"],
    ["🌐 Til", "ℹ️ Yordam"]
  ]).resize();
}

bot.start(async (ctx) => {
  getUser(ctx.from.id);
  await ctx.reply(
    "Salom! 👋\n\nRasm yoki matn yuboring — test savollarini AI yordamida yechib beraman.\n\n💳 To'lov qilgandan keyin chek rasmini yuboring.",
    mainKeyboard()
  );
});

bot.command("stats", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("Bu buyruq faqat admin uchun.");

  const users = Object.keys(store.users).length;
  let totalUsedFree = 0;
  let totalPaidLeft = 0;

  for (const id of Object.keys(store.users)) {
    totalUsedFree += store.users[id].usedTests || 0;
    totalPaidLeft += store.users[id].paidTests || 0;
  }

  await ctx.reply(
    `📊 Statistika\n\n` +
    `👥 Jami foydalanuvchi: ${users}\n` +
    `🆓 Ishlatilgan free testlar: ${totalUsedFree}\n` +
    `💎 Qolgan paid testlar: ${totalPaidLeft}`
  );
});

bot.command("id", async (ctx) => {
  await ctx.reply(`Chat ID: ${ctx.chat.id}`);
});

bot.command("chek", async (ctx) => {
  await ctx.reply("Chek rasmini yuboring va captionga 'chek' deb yozing.");
});

bot.hears("📊 Limit", async (ctx) => {
  const user = getUser(ctx.from.id);
  await ctx.reply(
    `📊 Hisob\n\n` +
    `Free ishlatilgan: ${user.usedTests}/${FREE_LIMIT}\n` +
    `Paid qolgan: ${user.paidTests}\n` +
    `Jami qolgan test: ${remainingTests(user)}`
  );
});

bot.hears("💳 Tariflar", async (ctx) => {
  await ctx.reply(
    `💳 Tariflar\n\n` +
    `30 test — $${PLANS.plan_30.price} (~${PLANS.plan_30.uzs} so'm)\n` +
    `60 test — $${PLANS.plan_60.price} (~${PLANS.plan_60.uzs} so'm)\n` +
    `90 test — $${PLANS.plan_90.price} (~${PLANS.plan_90.uzs} so'm)\n\n` +
    `To'lov karta: ${PAYMENT_CARD}\n` +
    `Chekni admin yoki guruhga yuboring.`
  );
});

bot.hears("🌐 Til", async (ctx) => {
  await ctx.reply("Hozircha asosiy til: o'zbek tili.");
});

bot.hears("ℹ️ Yordam", async (ctx) => {
  await ctx.reply(
    `ℹ️ Yordam\n\n` +
    `1. Matn yuboring — savol yechiladi\n` +
    `2. Rasm yuboring — rasmdagi savol o'qiladi\n` +
    `3. To'lovdan keyin chek rasmini yuboring\n` +
    `4. /id — chat ID olish\n` +
    `5. /stats — admin statistika`
  );
});

async function solveQuestionWithAI(inputText) {
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content: "Test savollariga qisqa va aniq javob ber. Agar variantlar bo'lsa to'g'ri javobni ajratib ko'rsat."
      },
      { role: "user", content: inputText }
    ],
    temperature: 0.2
  });

  return response.choices[0].message.content;
}

async function analyzeImageWithAI(imageUrl) {
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      {
        role: "system",
        content: "Rasm ichidagi test savollarini o'qib, to'g'ri javobni qisqa va aniq yoz."
      },
      {
        role: "user",
        content: [
          { type: "text", text: "Rasmdagi test savolini yechib ber." },
          { type: "image_url", image_url: { url: imageUrl } }
        ]
      }
    ],
    temperature: 0.2
  });

  return response.choices[0].message.content;
}

bot.on("photo", async (ctx) => {
  const caption = ctx.message.caption?.toLowerCase() || "";
  const isReceipt =
    caption.includes("chek") ||
    caption.includes("to'lov") ||
    caption.includes("tolov") ||
    caption.includes("payment");

  if (isReceipt) {
    try {
      if (!ADMIN_GROUP_ID) {
        return ctx.reply("❌ ADMIN_GROUP_ID sozlanmagan.");
      }

      await ctx.telegram.forwardMessage(
        ADMIN_GROUP_ID,
        ctx.chat.id,
        ctx.message.message_id
      );

      await ctx.telegram.sendMessage(
        ADMIN_GROUP_ID,
        `📥 Yangi chek yuborildi\n` +
        `👤 User: ${ctx.from.first_name || ""} ${ctx.from.last_name || ""}\n` +
        `🆔 ID: ${ctx.from.id}\n` +
        `🔗 Username: @${ctx.from.username || "yo'q"}`
      );

      return ctx.reply("✅ Chekingiz adminga yuborildi. Tasdiqlanishi kutilmoqda.");
    } catch {
      return ctx.reply("❌ Chekni yuborishda xatolik yuz berdi.");
    }
  }

  const user = getUser(ctx.from.id);

  if (!canUseTest(user)) {
    return ctx.reply(
      `❌ Bepul limit tugagan.\n\nTarif olish uchun: ${PAYMENT_CARD}\nTo'lovdan keyin chek rasmini yuboring.`
    );
  }

  await ctx.reply("📸 Rasm tahlil qilinmoqda...");

  try {
    const photos = ctx.message.photo;
    const fileId = photos[photos.length - 1].file_id;
    const file = await ctx.telegram.getFile(fileId);
    const imageUrl = `https://api.telegram.org/file/bot${BOT_TOKEN}/${file.file_path}`;

    const answer = await analyzeImageWithAI(imageUrl);
    consumeTest(user);
    await ctx.reply(answer);
  } catch {
    await ctx.reply("❌ Rasmni tahlil qilishda xatolik yuz berdi.");
  }
});

bot.on("text", async (ctx) => {
  const user = getUser(ctx.from.id);

  if (!canUseTest(user)) {
    return ctx.reply(
      `❌ Bepul limit tugagan.\n\nTarif olish uchun: ${PAYMENT_CARD}`
    );
  }

  await ctx.reply("⏳ Savol yechilmoqda...");

  try {
    const answer = await solveQuestionWithAI(ctx.message.text);
    consumeTest(user);
    await ctx.reply(answer);
  } catch {
    await ctx.reply("❌ Xatolik yuz berdi. Keyinroq urinib ko'ring.");
  }
});

bot.on("document", async (ctx) => {
  await ctx.reply("Hozircha faqat matn va rasm qo'llab-quvvatlanadi.");
});

bot.command("addtests", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("Bu buyruq faqat admin uchun.");

  const parts = ctx.message.text.split(" ");
  if (parts.length < 3) return ctx.reply("Format: /addtests user_id soni");

  const userId = parts[1];
  const count = Number(parts[2]);

  if (!store.users[userId]) {
    store.users[userId] = {
      lang: "uz",
      usedTests: 0,
      paidTests: 0,
      createdAt: new Date().toISOString()
    };
  }

  store.users[userId].paidTests += count;
  save();

  await ctx.reply(`✅ ${userId} foydalanuvchiga ${count} ta test qo'shildi.`);
});

bot.catch((err) => {
  console.error("BOT ERROR:", err);
});

bot.launch();
console.log("Bot ishga tushdi");

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
