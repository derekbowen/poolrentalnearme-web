// Send via the "Pool Rental Near Me" Messaging Service when configured (gives
// Twilio Advanced Opt-Out + correct 'notifications' use case); otherwise fall
// back to the verified toll-free From number. Returns the Twilio message
// (with .sid). Twilio throws code 21610 if the recipient has opted out.
const twilioClient = require('extensions/common/mod/sms/instance');
const { senderPhoneNumber } = require('extensions/common/config/sms');

const MSID = process.env.TWILIO_MESSAGING_SERVICE_SID;

let isTwilioAuthDown = false;

const twsend = async ({ body, phoneNumber }) => {
  if (!body || !phoneNumber) return null;
  // Platform SMS is US-only (US 10DLC sender). International numbers must not
  // generate doomed Twilio sends - callers already treat null as 'not sent'.
  const digits = String(phoneNumber).replace(/\D/g, '');
  const usOk = (digits.length === 11 && digits[0] === '1') || digits.length === 10;
  if (!usOk) { console.log('[twsend] skipped non-US number'); return null; }
  const opts = MSID
    ? { body, to: phoneNumber, messagingServiceSid: MSID }
    : { body, to: phoneNumber, from: senderPhoneNumber };
  try {
    const msg = await twilioClient.messages.create(opts);
    if (isTwilioAuthDown) {
      console.log('[twsend] Twilio credentials accepted again, sends resumed');
      isTwilioAuthDown = false;
    }
    return msg;
  } catch (e) {
    // 20003 = Twilio rejected the account credentials: every send fails until
    // someone fixes the account, so say so once rather than per message.
    if (e && e.code === 20003 && !isTwilioAuthDown) {
      console.log('[twsend] TWILIO AUTH FAILED (20003): TWILIO_ACCOUNT_SID/AUTH_TOKEN rejected or the account is suspended, no SMS will go out until it clears');
      isTwilioAuthDown = true;
    }
    throw e;
  }
};

module.exports = twsend;
