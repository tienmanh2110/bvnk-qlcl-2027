const apiKey=process.env.GROQ_API_KEY;
if(!apiKey){console.error('Thiếu GROQ_API_KEY. Tạo .env hoặc đặt biến môi trường rồi chạy lại.');process.exit(1);}
const model=process.env.GROQ_MODEL||'openai/gpt-oss-20b';
const response=await fetch('https://api.groq.com/openai/v1/chat/completions',{
 method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},
 body:JSON.stringify({model,messages:[{role:'user',content:'Trả lời ngắn bằng tiếng Việt: API Groq kết nối thành công.'}],temperature:0.2,max_completion_tokens:100})
});
const data=await response.json().catch(()=>({}));
if(!response.ok){console.error('Groq API lỗi:',data?.error?.message||response.status);process.exit(1);}
console.log('KẾT NỐI GROQ THÀNH CÔNG');console.log('Model:',data.model||model);console.log(data.choices?.[0]?.message?.content||'(Không có nội dung trả về)');
