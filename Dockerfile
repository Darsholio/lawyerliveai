# Use the official Node.js 18 image.
FROM node:18-slim

# Set the working directory in the container.
WORKDIR /app

# Copy package.json and package-lock.json to the working directory.
COPY package*.json ./

# Install project dependencies.
RUN npm install

# Copy the rest of the application code to the working directory.
COPY . .

# Build the Next.js application.

RUN npm run build

# Expose the port the app runs on.
EXPOSE 3000

# Set the command to start the application.
CMD ["npm", "start"]

