# oren-finance

Oren in your terminal: your portfolio, stock charts and signals, and an agent you can ask about the market. Trades you approve on your phone or in your browser; the terminal never signs.

```bash
npx oren-finance
```

Needs Node 24 or newer. Installed with `npm i -g oren-finance`, the command is `oren`; with npx, use `npx oren-finance` in place of `oren` below.

- `oren` opens your portfolio. The first run connects your Oren account in the browser.
- `oren NVDA` opens a stock. Works before you connect.
- `oren ask "how is my portfolio doing?"` starts a chat with Oren's agent.
- `oren login` and `oren logout` connect and disconnect this computer.

In the app:
- `a` asks the agent.
- `/` searches.
- `b` and `s` buy and sell.
- `1`–`4` switch the chart range.
- `q` quits.

A trade becomes a request you review and sign in your Oren wallet: scan the QR code with your phone, or press `o` to open it in your browser. Nothing moves until you sign.

More at [oren.finance](https://oren.finance).
