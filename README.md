# Universal AI Portfolio Manager

Full-stack TypeScript / React investment research workspace with quantitative portfolio optimization, stress testing, international finance currency-risk & natural-hedge analytics, and Gemini AI tooling.

## Running locally on your computer

### Prerequisites
- [Node.js](https://nodejs.org/) v20+ (includes `npm`)

### Setup & start
1. Download/extract or clone this project folder onto your computer, then open a terminal inside the project directory.
2. Install dependencies:
   ```bash
   npm install
   ```
3. (Optional) Create a `.env` file by copying `.env.example` and adding your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Edit `.env`:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-4-hydrogen
   ENABLE_AI=true
   ```
   *(You can also skip `.env` and enter your Gemini API key directly in the sidebar under **Connect AI**.)*
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Open your browser to `http://localhost:3000`.

### Production build
```bash
npm run build
npm start
```
