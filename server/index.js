import app from './app.js';

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`🚀 API Сервер запущен на порту ${PORT}`);
  console.log(`📖 Документация API: http://localhost:${PORT}/docs`);
});
