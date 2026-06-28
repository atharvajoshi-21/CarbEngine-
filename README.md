# CarbEngine-
AI-powered Electron desktop app that monitors digital activity, estimates your computer's carbon footprint, and provides real-time analytics and sustainability recommendations to promote energy-efficient computing.

<div align="center">

# 🌱 CarbEngine

### Intelligent Digital Carbon Footprint Monitoring Platform

Measure • Analyze • Reduce

CarbEngine is an Electron-based desktop application that monitors computer activity, estimates digital energy consumption, calculates carbon emissions, and provides AI-powered sustainability insights to help users build greener digital habits.

<p align="center">

![Electron](https://img.shields.io/badge/Electron-Desktop-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=node.js&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2023-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Platform](https://img.shields.io/badge/Platform-Windows-blue?style=for-the-badge)
![License](https://img.shields.io/badge/License-MIT-success?style=for-the-badge)

</p>



</div>

---

# Table of Contents

- Overview
- Features
- Architecture
- Technology Stack
- Screenshots
- Installation
- System Requirements
- Performance
- Roadmap
- FAQ
- Contributing
- Acknowledgements
- Changelog
- License

---

# Overview

Modern computing contributes to global electricity consumption and indirectly generates carbon emissions. Although the environmental impact of a single device may appear minimal, continuous digital activity across millions of users creates a significant carbon footprint.

CarbEngine bridges the gap between digital productivity and environmental sustainability by transforming raw system activity into meaningful environmental analytics.

The application continuously monitors desktop usage, estimates energy consumption, converts it into CO₂ emissions using configurable carbon intensity models, and provides intelligent recommendations that encourage sustainable computing practices.

Unlike traditional monitoring software, CarbEngine focuses on environmental awareness rather than system diagnostics.

---

# Features

| Feature | Description |
|----------|-------------|
| 📊 Real-Time Monitoring | Monitor active sessions, idle time, and overall computer usage. |
| ⚡ Energy Estimation | Estimate energy consumption based on device activity. |
| 🌍 Carbon Footprint | Calculate estimated CO₂ emissions using configurable carbon intensity models. |
| 📈 Analytics Dashboard | Interactive charts showing historical trends and usage statistics. |
| 🤖 AI Insights | Receive intelligent recommendations for reducing energy consumption. |
| 🎯 Sustainability Goals | Set daily and monthly environmental targets. |
| 📄 Reports | Generate historical sustainability reports. |
| 🔒 Privacy First | All processing occurs locally without collecting personal content. |

---

# Architecture

```text
                    User Activity
                          │
                          ▼
                Activity Monitoring Layer
                          │
                          ▼
                 Data Collection Engine
                          │
          ┌───────────────┴───────────────┐
          ▼                               ▼
 Energy Consumption Engine        Usage Analytics
          │                               │
          └───────────────┬───────────────┘
                          ▼
             Carbon Footprint Calculator
                          │
                          ▼
               AI Recommendation Engine
                          │
                          ▼
                 Dashboard & Reports
```

---

# Technology Stack

| Layer | Technology |
|---------|------------|
| Desktop Framework | <img src="https://skillicons.dev/icons?i=electron" height="25"/> Electron |
| Runtime | <img src="https://skillicons.dev/icons?i=nodejs" height="25"/> Node.js |
| Programming Language | <img src="https://skillicons.dev/icons?i=js" height="25"/> JavaScript |
| Frontend | <img src="https://skillicons.dev/icons?i=html,css" height="25"/> HTML5 & CSS3 |
| Charts | Chart.js |
| Database | SQLite |
| Version Control | <img src="https://skillicons.dev/icons?i=git,github" height="25"/> Git & GitHub |

---

# Screenshots

# 📸 Application Screenshots

Experience CarbEngine's intuitive interface designed to help users monitor their digital energy consumption and environmental impact.

---

## 📊 Dashboard

<p align="center">
  <img src="./assets/dashboard.png.png" alt="Dashboard" width="100%">
</p>

The dashboard provides a comprehensive overview of your digital carbon footprint, energy consumption, system usage statistics, and sustainability score.

---

## 📈 Analytics

<p align="center">
  <img src="./assets/analytics.png.png" alt="Analytics" width="100%">
</p>

Analyze historical energy consumption, carbon emission trends, and detailed usage analytics through interactive visualizations.

---

## 🖥️ Live Monitor

<p align="center">
  <img src="./assets/live monitor.png.png" alt="Live Monitor" width="100%">
</p>

Monitor system activity in real time, including active sessions, idle time, CPU usage, and estimated energy consumption.

---

## 🌐 Internet Usage

<p align="center">
  <img src="./assets/Internet Usage.png.png" alt="Internet Usage" width="100%">
</p>

Track internet activity and understand its contribution to overall digital energy consumption and carbon emissions.

---

---

# Installation

## Clone the repository

```bash
git clone https://github.com/atharvajoshi-21/CarbEngine.git
```

## Navigate into the project

```bash
cd CarbEngine
```

## Install dependencies

```bash
npm install
```

## Run the application

```bash
npm run dev
```

---

# System Requirements

## Minimum

- Windows 10 (64-bit)
- Intel Core i3
- 4 GB RAM
- 200 MB Storage

## Recommended

- Windows 11
- Intel Core i5 / Ryzen 5
- 8 GB RAM
- SSD Storage
- 1920×1080 Display

---

# Performance

CarbEngine is optimized for lightweight background execution.

| Metric | Typical Usage |
|----------|---------------|
| Memory Usage | 60–120 MB |
| CPU Usage | 1–4% |
| Startup Time | <3 seconds |
| Disk Usage | <5 MB/day |
| Battery Impact | Minimal |

---

# Privacy

CarbEngine follows a privacy-first architecture.

The application does **not**

- Record keystrokes
- Capture passwords
- Access personal files
- Monitor browsing history
- Upload user activity

Only anonymous system activity metrics required for carbon estimation are processed locally.

---

# Roadmap

- [ ] Cross-platform support
- [ ] Machine Learning based energy prediction
- [ ] Carbon Intensity API integration
- [ ] Sustainability Score
- [ ] Dark Mode
- [ ] Weekly PDF Reports
- [ ] Team Dashboard

---

# FAQ

### How is carbon emission calculated?

Energy consumption is estimated using system activity metrics and converted into CO₂ emissions using configurable carbon intensity factors.

---

### Does CarbEngine collect personal information?

No.

All processing occurs locally and no personal content is collected.

---

### Can the application work offline?

Yes.

Internet access is not required for core functionality.

---

### Will CarbEngine slow down my computer?

No.

The application is designed to consume minimal CPU and memory resources.

---

### Is CarbEngine open source?

Yes.

Contributions are welcome.

---

# Acknowledgements

Special thanks to the open-source community and the developers behind:

- Electron
- Node.js
- SQLite
- Chart.js
- Git
- GitHub

---

# Changelog

## v1.0.0

Initial Release

### Added

- Desktop activity monitoring
- Carbon footprint estimation
- Energy consumption analytics
- Dashboard
- Sustainability reports
- AI recommendation engine

---

# Author

## Atharva Joshi

Full Stack Developer

GitHub: https://github.com/atharvajoshi-21

---

<div align="center">

### 🌍 Build Smarter. Consume Less. Sustain More.

If you found this project useful, consider giving it a ⭐

</div>
