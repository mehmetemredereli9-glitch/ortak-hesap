using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OrtakHesap.Api.Migrations
{
    /// <inheritdoc />
    public partial class Dispute : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "DisputeNote",
                table: "Expenses",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "DisputedAt",
                table: "Expenses",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "DisputedBy",
                table: "Expenses",
                type: "TEXT",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DisputeNote",
                table: "Expenses");

            migrationBuilder.DropColumn(
                name: "DisputedAt",
                table: "Expenses");

            migrationBuilder.DropColumn(
                name: "DisputedBy",
                table: "Expenses");
        }
    }
}
