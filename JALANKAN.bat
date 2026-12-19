@echo off
cd /d "%~dp0"
start "Backend Graha - jangan ditutup" cmd /k "cd backend && npm run dev"
start "Frontend Graha - jangan ditutup" cmd /k "cd frontend && npm run dev -- --open"
