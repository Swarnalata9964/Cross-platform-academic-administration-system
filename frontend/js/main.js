/**
 * Academic Administration System
 * Frontend Core Script (Phase 0 Baseline)
 */

document.addEventListener("DOMContentLoaded", () => {
    console.log("Academic Administration System frontend initialized.");

    // Mobile Navigation Toggle Handler
    const toggleBtn = document.getElementById("mobile-menu-toggle");
    const sidebarNav = document.querySelector(".sidebar-nav");
    if (toggleBtn && sidebarNav) {
        toggleBtn.addEventListener("click", () => {
            const isShown = sidebarNav.classList.toggle("show");
            toggleBtn.setAttribute("aria-expanded", isShown ? "true" : "false");
        });
    }

    // Sidebar Submenu Dropdown & Persistence Handler
    const userMgmtToggle = document.getElementById("nav-user-management");
    const userSubmenu = document.getElementById("submenu-users");

    if (userMgmtToggle && userSubmenu) {
        const hasActiveChild = !!userSubmenu.querySelector(".sidebar-sublink.active");

        if (hasActiveChild) {
            userMgmtToggle.classList.add("parent-active");
            userMgmtToggle.setAttribute("aria-expanded", "true");
            userSubmenu.classList.add("show");
        } else {
            const savedState = localStorage.getItem("admin_nav_user_management_open");
            if (savedState === "true") {
                userMgmtToggle.setAttribute("aria-expanded", "true");
                userSubmenu.classList.add("show");
            } else if (savedState === "false") {
                userMgmtToggle.setAttribute("aria-expanded", "false");
                userSubmenu.classList.remove("show");
            }
        }

        // Handle fallback toggle in environments where Bootstrap JS data-api might not bind
        userMgmtToggle.addEventListener("click", (e) => {
            if (userMgmtToggle.getAttribute("href")?.startsWith("#")) {
                e.preventDefault();
            }
            if (typeof bootstrap === "undefined") {
                const isShown = userSubmenu.classList.toggle("show");
                userMgmtToggle.setAttribute("aria-expanded", isShown ? "true" : "false");
                localStorage.setItem("admin_nav_user_management_open", isShown ? "true" : "false");
            }
        });

        // Sync state and persistence when Bootstrap collapse transitions
        userSubmenu.addEventListener("shown.bs.collapse", () => {
            userMgmtToggle.setAttribute("aria-expanded", "true");
            localStorage.setItem("admin_nav_user_management_open", "true");
        });

        userSubmenu.addEventListener("hidden.bs.collapse", () => {
            userMgmtToggle.setAttribute("aria-expanded", "false");
            localStorage.setItem("admin_nav_user_management_open", "false");
        });
    }
});

// Note: Base API configuration (API_BASE_URL) is defined in js/api.js
