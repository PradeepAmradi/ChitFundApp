#!/bin/bash
cd "$(dirname "$0")" || exit 1

echo "🚀 Starting ChitFund Development Environment"
echo "============================================="

# Start web development server on port 8080
echo "🌐 Starting Web Development Server on port 8080..."
cd web && python3 server.py &
WEB_PID=$!

# Wait for web server to start
sleep 2

# Test web server health
echo "🔍 Testing web server health..."
curl -f http://localhost:8080/health > /dev/null 2>&1
if [ $? -eq 0 ]; then
    echo "✅ Web server is running and healthy!"
else
    echo "❌ Web server health check failed"
fi

# Optional: Start backend API server on port 8081 if available
echo "🔧 Attempting to start Backend API Server on port 8081..."
PORT=8081 ./start-backend.sh > backend.log 2>&1 &
BACKEND_PID=$!

echo "The live backend builds before listening. Check http://localhost:8081/api or backend.log."

echo ""
echo "🎉 Development environment is ready!"
echo "🌐 Web Application: http://localhost:8080"
echo "📚 Application works in Mock Data mode by default"
echo "⚙️  You can switch between Mock/Live data in the app settings"
echo ""
echo "Press Ctrl+C to stop all servers"

# Function to cleanup on exit
cleanup() {
    echo ""
    echo "🛑 Stopping servers..."
    kill $WEB_PID 2>/dev/null
    kill $BACKEND_PID 2>/dev/null
    echo "✅ All servers stopped"
    exit 0
}

# Trap Ctrl+C
trap cleanup INT

# Wait for user to stop
wait