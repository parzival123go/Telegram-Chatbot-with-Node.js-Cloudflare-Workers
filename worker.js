/**
 * Welcome to Cloudflare Workers! This is your first worker.
 *
 * - Run "npm run dev" in your terminal to start a development server
 * - Open a browser tab at http://localhost:8787/ to see your worker in action
 * - Run "npm run deploy" to publish your worker
 *
 * Learn more at https://developers.cloudflare.com/workers/
 */

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'POST') {
      try {
        const payload = await request.json();
        if (!payload.message) return new Response("No message");

        const { chat, text, from } = payload.message;

        if (text === '/start') {
          // 1. Check if user exists
          const { results } = await env.DB.prepare('SELECT id FROM users WHERE id = ?')
            .bind(from.id)
            .run();

          if (results && results.length > 0) {
            await this.sendMessage(env, chat.id, `Welcome back, ${from.first_name}!`);
          } else {
            // 2. Insert new user safely
            await env.DB.prepare(`
              INSERT INTO users (id, firstname, username, created_at) 
              VALUES (?, ?, ?, ?)
            `)
            .bind(
              from.id, 
              from.first_name || "User", 
              from.username || "N/A", 
              new Date().toUTCString()
            )
            .run();

            await this.sendMessage(env, chat.id, `Welcome! Nice to meet you, ${from.first_name}.`);
            await this.sendMessage(env, chat.id, `I am here to help you focus more on the positive. Whenever you feel grateful for something, I suggest you send me a message !`);          }
          } else if (text.startsWith('/grateful')) {

          const [command, list] = text.split(" ");

          if (command !== "/grateful" || !list?.length) {
            await this.sendParseModeMessage(
              env,
              chat.id,
              "Correct format is: `/grateful life`"
            );
            return new Response("OK");
          }

            const utcDate = new Date();
            const today = `${utcDate.getMonth() + 1}-${utcDate.getDate()}-${utcDate.getFullYear()}`;
        
            //  Check if they already posted today
            const { results } = await env.DB
                .prepare('SELECT * FROM reasons WHERE user_id = ? AND created_at = ?')
                .bind(from.id, today)
                .run();
        
            if (results && results.length > 0) {
                const result = results[0];
                await this.sendMessage(env, chat.id, `Today you are grateful for: ${result.list}!`);
            } else {
                const reasons = text.replace('/grateful', '').trim();
        
                if (!reasons) {
                    await this.sendMessage(env, chat.id, "Please add what you are grateful for! Example: /grateful my family");
                    return new Response("OK");
                }
        
                // Insert into the new reasons table
                const info = await env.DB.prepare(`
                    INSERT INTO reasons (user_id, list, created_at) VALUES (?, ?, ?)
                `)
                .bind(from.id, reasons, today)
                .run();
        
                if (info.success) {
                    await this.sendMessage(env, chat.id, 'Thank you for letting me know! Your record has been saved.');
                } else {
                    await this.sendMessage(env, chat.id, 'Something went wrong: /grateful command');
                }
            }
        }else if (text.includes('/edit')) {
          const [command, date, ...reasons] = text.split(' ');
          const dateRegExp = new RegExp(/\d{1,2}\-\d{1,2}\-\d{4}/gm);

          if (command !== "/edit" || !dateRegExp.test(date) || !reasons?.length) {
            await this.sendParseModeMessage(
              env,
              chat.id,
              "Correct format is: `/edit 1-1-2025 life`"
            );
            return new Response("OK");
          }

          const reasonsPrepared = reasons.map((reason) => reason.replace(',', '')).join(', ');
        
          const { results } = await env.DB
            .prepare('SELECT * FROM reasons WHERE user_id = ? AND created_at = ?')
            .bind(from.id, date)
            .run();
        
          if (results?.length) {
            const info = await env.DB.prepare(`
              UPDATE reasons SET list = '${reasonsPrepared}' WHERE user_id = ${from.id} AND created_at = '${date}'
            `).run();
        
            if (info.success) {
              await this.sendMessage(env, chat.id, `Your record for ${date} has been updated successfully.`);
            } else {
              await this.sendMessage(env, chat.id, 'Something went wrong: /edit command');
            }
          } else {
            await this.sendMessage(env, chat.id, `It appears that you do not have a record created on ${date}.`);
          }
        }
        else if (text.includes('/history')) {
          const [command, days = 3] = text.split(' ');
          const formattedDays = Number(days);

          if (
            command !== "/history" ||
            !(Number.isInteger(formattedDays) && formattedDays > 0 && formattedDays <= 31)
          ) {
            await this.sendParseModeMessage(
              env,
              chat.id,
              "Correct format is: `/history 3`"
            );
            return new Response("OK");
          }
        
          const { results } = await env.DB
            .prepare('SELECT * FROM reasons WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
            .bind(from.id, days)
            .run();
        
          if (results?.length) {
            const formatted = results.map((result) => `${result.created_at}: ${result.list}`).join('\n');
            
            await this.sendMessage(env, chat.id, `Recent History:\n${formatted}`);
          } else {
          await this.sendMessage(env, chat.id, 'You have no records yet.');
          }
        }else if (text === '/commands') {
          const commands = [
            "/start: begins interaction with the bot.",
            "/grateful <i>list</i>: creates record. Required parameter: <code>list</code>.",
            "/edit <i>date</i> <i>list</i>: updates record. Required parameters: <code>date</code>, <code>list</code>.",
            "/history <i>days</i>: shows history. Optional parameter: <code>days</code>."
          ]
        
          for (const command of commands) {
            await this.sendParseModeMessage(env, chat.id, command, 'HTML');
          }
        } else {
          await this.sendMessage(env, chat.id, 'This command is not recognized. To list the available commands use /commands');
        }
      } catch (err) {
        // This will now show up in your Cloudflare Logs
        console.error("Worker Error:", err.message);
        return new Response(`Error: ${err.message}`, { status: 500 });
      }
    }
    return new Response("OK");  
  },

  async sendMessage(env, chatId, text) {
    if (!env.API_KEY) throw new Error("API_KEY is missing in environment variables");
    
    const url = `https://api.telegram.org/bot${env.API_KEY}/sendMessage?chat_id=${chatId}&text=${encodeURIComponent(text)}`;
    return await fetch(url);
  },
  async sendParseModeMessage(env, chatId, text, parseMode = 'MarkdownV2') {
    const url = `https://api.telegram.org/bot${env.API_KEY}/sendMessage?chat_id=${chatId}&text=${text}&parse_mode=${parseMode}`;
    await fetch(url);
  }
};

// {
//   "message": {
//     "message_id": 73,
//     "from": {
//       "id": "id of user",
//       "is_bot": false,
//       "first_name": "name of user",
//       "username": "username of user",
//       "language_code": "en"
//     },
//     "chat": {
//       "id": id of chat,
//       "first_name": "name of user",
//       "username": "username of user",
//       "type": "private"
//     },
//     "date": 1662102031,
//     "text": "hi"
//   }
// }