import express from "express";
import cors from "cors"
import dotenv from "dotenv"
import bodyParser from "body-parser";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";


import { db } from "./config/db.js";


dotenv.config()

const hashedPass = '$2b$10$1Zhzo9ieNLdyePmasTLol.93xUUrcS6AKw2d4wVmiN8T4xLt/d7wu'

const app = express()
const port = 3000;

app.use(express.json())
app.use(express.urlencoded({ extended: false }))
app.use(cors(
    {
        origin: "http://localhost:5173",
        credentials: true,
    }
));
app.use(bodyParser.json());



// my nodemail transporter

const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: +process.env.EMAIL_PORT,
    secure: false,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
    tls: {
        rejectUnauthorized: false,
    },
});


const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, "uploads/");
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + path.extname(file.originalname));
    },
});


const upload = multer({ storage });
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);





app.use("/uploads", express.static(path.join(__dirname, "uploads")));


app.get("/api", (req, res) => {
    res.json({
        message: "welcome to sanatech"
    })
})


app.post("/api/admin/login", async (req, res) => {
    console.log('Admin login route hitted');
    const { email, password } = req.body;
    console.log("incoming detail is ", email, password);

    const check = await db.query('SELECT * FROM Admin_table WHERE email = $1', ["morriscotech@gmail.com"]);
    const admins = check.rows

    const admin = admins.find(eachAdmin => eachAdmin.email === email && eachAdmin.password === password)

    if (!admin) {
        return res.status(401).json({ message: "invalid credentials" })
    }

    // wanna create my payload

    const payload = {
        id: admin.id,
        email: admin.email,
        role: admin.role
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES });
    res.status(200).json({ message: "login successful", token })
    console.log("does admin exist? ", admin);

});

// middleware
const jwtAuthenticate = (req, res, next) => {
    const authHeaders = req.headers.authorization;

    if (!authHeaders) {
        return res.status(401).json({ message: "Authorization header missing" })
    }

    // now I wanna extract my token
    const token = authHeaders.split(' ')[1];

    if (!token) {
        res.status(401).json({ message: "token missing" })
    }


    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.admin = decoded;
        next()
    } catch (error) {
        return res.status(403).json({ message: 'Invalid or expired token' });

    }
};


app.get("/api/admin-dashboard", jwtAuthenticate, (req, res) => {
    console.log("protected route hitted");

    res.json({ message: "dashboard accessed", admin: req.admin })
})



// send messages

app.post("/api/send-message", async (req, res) => {
    console.log("send message route hitted");

    const { name, email, subject, message } = req.body;

    if (name === "" || email === "" || subject === "" || message === "") {
        return res.status(403).json({ message: "invalid form input" })
    }



    try {
        await transporter.sendMail({
            from: email,
            to: process.env.ADMIN_ADDRESS,
            subject: subject,
            text: `NAME: ${name} \n\n email: ${email}\n\n MESSAGE: ${message}`,
        });

        res.status(200).json({ status: 200 })
        const insertMessage = await db.query('INSERT INTO message(name,email,subject,message) VALUES ($1,$2,$3,$4)', [name, email, subject, message])


    } catch (error) {
        console.log("error sending email: ", error);
        res.status(500).json({ status: 500 })

    }

})


// fetch message api
app.get("/api/fetch-messages", async (req, res) => {
    console.log("fetch message route hitted");

    const fetchMessage = await db.query('SELECT * FROM message ORDER BY id DESC');
    const messages = fetchMessage.rows;
    const count = fetchMessage.rowCount;
    console.log("messages are ", fetchMessage.rowCount);

    if (count <= 0) {
        return res.json({
            message: "no message",
            status: "empty"
        })
    }
    res.status(200).json({
        message: "message available",
        messages: messages
    })

})



// Edit services api

// add to service api
app.post("/api/add-service", upload.fields([{ name: "image" }, { name: "icon" }]), (req, res) => {
    console.log("add to service route hit");

    const { title, description, features } = req.body;

    const upload = multer({ dest: "uploads/" });
    // Handle uploaded files safely
    const image = req.files["image"] ? req.files["image"][0].filename : null;
    const icon = req.files["icon"] ? req.files["icon"][0].filename : null;

    const featureList = JSON.parse(features);

    const sql = `
      INSERT INTO services (title, description, icon, image, features) 
      VALUES ($1, $2, $3, $4, $5)
    `;

    db.query(sql, [title, description, icon, image, JSON.stringify(featureList)], (err, result) => {
        if (err) return res.status(500).json({ error: err.message });

        res.json({
            success: true,
            message: "Service added successfully!",
            data: { title, description, icon, image, features: featureList }
        });
    });
});


// fetch service from db
app.get("/api/fetch-service", (req, res) => {
    console.log("fetch service route hit");

    const sql = "SELECT * FROM services ORDER BY id DESC";

    db.query(sql, (err, result) => {
        if (err) {
            console.error("Error fetching services:", err.message);
            return res.status(500).json({ error: "Failed to fetch services" });
        }

        res.json({
            success: true,
            services: result.rows,
        });
    });
});


// individial service page 
app.get("/api/fetch-service/:slug", (req, res) => {
    const { slug } = req.params;
    const sql = "SELECT * FROM services WHERE LOWER(REPLACE(title, ' ', '-')) = $1 LIMIT 1";
    db.query(sql, [slug], (err, result) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        if (result.rows.length === 0) return res.json({ success: false, message: "Service not found" });
        res.json({ success: true, service: result.rows[0] });
    });
});



// delete service 
app.delete("/api/delete-service/:id", (req, res) => {
    const { id } = req.params;
    db.query("DELETE FROM services WHERE id = $1", [id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, message: "Service deleted" });
    });
});



// individual edit service page (update service by ID)
app.put("/api/individual-service-edit/:id", upload.fields([{ name: "image" }, { name: "icon" }]), (req, res) => {
    console.log("edit service route hitted");

    const { id } = req.params;
    const { title, description, features } = req.body;

    const image = req.files["image"] ? req.files["image"][0].filename : null;
    const icon = req.files["icon"] ? req.files["icon"][0].filename : null;

    let featureList = [];
    try {
        featureList = JSON.parse(features);
    } catch (err) {
        featureList = [];
    }

    const fetchSql = "SELECT * FROM services WHERE id = $1";
    db.query(fetchSql, [id], (fetchErr, fetchResult) => {
        if (fetchErr) return res.status(500).json({ success: false, error: fetchErr.message });
        if (fetchResult.rows.length === 0) return res.status(404).json({ success: false, message: "Service not found" });

        const existingService = fetchResult.rows[0];
        const updatedImage = image || existingService.image;
        const updatedIcon = icon || existingService.icon;

        const updateSql = `
      UPDATE services
      SET title = $1, description = $2, icon = $3, image = $4, features = $5
      WHERE id = $6
      RETURNING *
    `;

        db.query(updateSql, [title, description, updatedIcon, updatedImage, JSON.stringify(featureList), id], (updateErr, updateResult) => {
            if (updateErr) return res.status(500).json({ success: false, error: updateErr.message });

            res.json({
                success: true,
                message: "Service updated successfully!",
                service: updateResult.rows[0],
            });
        });
    });
});






app.listen(port, () => {
    console.log("server is running on port ", port);

})
